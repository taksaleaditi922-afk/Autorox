import mongoose from 'mongoose';

/**
 * A key a connected system (e.g. the GoCarClinic website) uses to send data
 * into one workshop. Only the SHA-256 of the key is stored; the key itself is
 * shown once when it is created.
 *
 * Not workshop-scoped by the tenant plugin: an incoming request is matched to
 * its workshop BY the key. Workshop-facing queries filter by tenantId.
 */
const apiKeySchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    /** What the key is for, e.g. gocarclinic. Stored on the bookings it sends. */
    source: { type: String, required: true, trim: true, lowercase: true, maxlength: 40 },
    /** First characters, so people can tell keys apart. */
    prefix: { type: String, required: true },
    hash: { type: String, required: true, unique: true },
    createdBy: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      email: { type: String, default: '' },
    },
    lastUsedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

apiKeySchema.index({ tenantId: 1, createdAt: -1 });

apiKeySchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    name: this.name,
    source: this.source,
    prefix: this.prefix,
    createdBy: this.createdBy?.email || '',
    createdAt: this.createdAt,
    lastUsedAt: this.lastUsedAt,
    revokedAt: this.revokedAt,
    active: !this.revokedAt,
  };
};

const ApiKey = mongoose.model('ApiKey', apiKeySchema) as mongoose.Model<mongoose.InferSchemaType<typeof apiKeySchema>, {}, { toSafeJSON(): any }>;
export default ApiKey;
