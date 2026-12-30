import mongoose from 'mongoose';

/**
 * Governance audit trail: who changed what, when and from where.
 *
 * Deliberately NOT workshop-scoped by the tenant plugin: platform staff read
 * entries across workshops, and sign-in attempts happen before a workshop is
 * known. Every workshop-facing query must filter by tenantId itself.
 */
const auditLogSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
    /** workshop: a workshop user acted; platform: platform staff; auth: sign-in & passwords; integration: a connected system. */
    scope: { type: String, enum: ['workshop', 'platform', 'auth', 'integration'], default: 'workshop' },
    actor: {
      kind: { type: String, enum: ['user', 'integration', 'system', 'anonymous'], default: 'user' },
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      name: { type: String, default: '' },
      email: { type: String, default: '' },
      role: { type: String, default: '' },
    },
    /** Machine-readable, e.g. jobcards.update, auth.login */
    action: { type: String, required: true },
    module: { type: String, default: '' },
    summary: { type: String, default: '' },
    outcome: { type: String, enum: ['success', 'denied', 'failed'], default: 'success' },
    method: { type: String, default: '' },
    path: { type: String, default: '' },
    statusCode: { type: Number, default: null },
    target: {
      type: { type: String, default: '' },
      id: { type: String, default: '' },
      label: { type: String, default: '' },
    },
    /** Sanitised request details (passwords, tokens and keys removed). */
    details: { type: mongoose.Schema.Types.Mixed, default: null },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

auditLogSchema.index({ tenantId: 1, at: -1 });
auditLogSchema.index({ scope: 1, at: -1 });
auditLogSchema.index({ 'actor.userId': 1, at: -1 });
// Keep about 13 months; older entries expire automatically.
auditLogSchema.index({ at: 1 }, { expireAfterSeconds: 400 * 86400 });

const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export default AuditLog;
