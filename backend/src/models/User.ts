import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import tenantScoped from '../tenancy/plugin.js';
import { PLATFORM_ROLE_IDS, platformRoleOf } from '../config/permissions.js';

export const ROLES = ['Admin', 'Service Manager', 'Service Advisor', 'Viewer'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    username: { type: String, trim: true },
    // Login identity, so unique across the whole platform (not per workshop).
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6, select: false },
    role: { type: String, enum: ROLES, default: 'Service Advisor' },
    advisorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Advisor', default: null },
    isActive: { type: Boolean, default: true },
    /** Platform operator: can open the console that manages every workshop. */
    isPlatformAdmin: { type: Boolean, default: false },
    /** Platform staff role (owner, admin, support, viewer); only for platform admins. */
    platformRole: { type: String, enum: [...PLATFORM_ROLE_IDS, null], default: null },
    /** Set when an admin gives a temporary password: the user must choose a new one. */
    mustChangePassword: { type: Boolean, default: false },
    /** Self-service reset link (only the SHA-256 of the token is stored). */
    passwordResetTokenHash: { type: String, default: null, select: false },
    passwordResetExpires: { type: Date, default: null, select: false },
    /** The user asked for a reset; shown to their workshop admin and platform staff. */
    passwordResetRequestedAt: { type: Date, default: null },
    lastLogin: { type: Date, default: null },
    /** Bumped on password change; tokens issued before it stop working. */
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Hash password before save
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id,
    name: this.name || this.username || '',
    username: this.username,
    email: this.email,
    role: this.role,
    advisorId: this.advisorId,
    tenantId: this.tenantId,
    isActive: this.isActive,
    isPlatformAdmin: this.isPlatformAdmin === true,
    platformRole: platformRoleOf(this),
    mustChangePassword: this.mustChangePassword === true,
    passwordResetRequestedAt: this.passwordResetRequestedAt || null,
    lastLogin: this.lastLogin,
  };
};

// Workshop-owned. Login and token checks look users up with runUnscoped().
userSchema.plugin(tenantScoped);
// Usernames are optional; when set they are unique inside the workshop.
userSchema.index({ passwordResetTokenHash: 1 }, { sparse: true });
userSchema.index(
  { tenantId: 1, username: 1 },
  { unique: true, partialFilterExpression: { username: { $type: 'string' } } }
);

const User = mongoose.model('User', userSchema) as mongoose.Model<mongoose.InferSchemaType<typeof userSchema>, {}, { matchPassword(password: string): Promise<boolean>; toSafeJSON(): any }>;
export default User;
