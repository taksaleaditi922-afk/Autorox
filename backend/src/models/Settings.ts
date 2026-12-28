import mongoose from 'mongoose';
import tenantScoped from '../tenancy/plugin.js';

/**
 * One settings document per workshop.
 * Holds the company profile printed on estimates and bills, defaults and the
 * enabled service types.
 */
const settingsSchema = new mongoose.Schema({
  company: {
    name: { type: String, default: 'My Workshop' },
    logo: { type: String, default: '' },
    address: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    whatsapp: { type: String, default: '' },
    gstNumber: { type: String, default: '' },
  },
  taxRate: { type: Number, default: 18 },
  currency: { type: String, default: 'INR' },
  inventory: {
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    agedStockDays: { type: Number, default: 90, min: 1 },
  },
  serviceTypes: [
    {
      name: { type: String, required: true, trim: true },
      category: { type: String, trim: true },
      isActive: { type: Boolean, default: true },
    },
  ],
}, { timestamps: true });

/** The current workshop's settings, created with defaults on first use. */
settingsSchema.statics.getSingleton = async function () {
  let doc = await this.findOne();
  if (!doc) {
    try {
      doc = await this.create({});
    } catch (err: any) {
      // Two first requests raced to create it; the other one won.
      if (err?.code !== 11000) throw err;
      doc = await this.findOne();
    }
  }
  return doc;
};

// Workshop-owned: one document per workshop.
settingsSchema.plugin(tenantScoped, { index: false });
settingsSchema.index({ tenantId: 1 }, { unique: true });

const Settings = mongoose.model('Settings', settingsSchema) as mongoose.Model<mongoose.InferSchemaType<typeof settingsSchema>> & { getSingleton(): Promise<any> };
export default Settings;
