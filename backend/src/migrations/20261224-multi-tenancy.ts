// ---------------------------------------------------------------------------
// One-time upgrade from the single-workshop database to multi-workshop.
//
//   npm run migrate:tenancy
//
// 1. Creates (or reuses) the workshop that owns all existing data.
// 2. Stamps every record that has no tenantId with that workshop.
// 3. Grants SEED_ADMIN_EMAIL platform administrator access, if that user exists.
// 4. Syncs indexes: drops the old platform-wide unique indexes (job card
//    number, bill number, product code, registration number, ...) and builds
//    the per-workshop ones.
//
// Safe to re-run. Take a backup first (mongodump) on a production database.
// ---------------------------------------------------------------------------

import mongoose from 'mongoose';
import env from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { runUnscoped } from '../tenancy/context.js';
import Tenant from '../models/Tenant.js';
import Advisor from '../models/Advisor.js';
import Customer from '../models/Customer.js';
import Estimate from '../models/Estimate.js';
import JobCard from '../models/JobCard.js';
import PartOrder from '../models/PartOrder.js';
import Product from '../models/Product.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import Sale from '../models/Sale.js';
import Settings from '../models/Settings.js';
import StockTransaction from '../models/StockTransaction.js';
import User from '../models/User.js';
import Vehicle from '../models/Vehicle.js';
import { slugify } from '../services/tenantService.js';

const SCOPED_MODELS: mongoose.Model<any>[] = [
  Advisor, Customer, Estimate, JobCard, PartOrder, Product, PurchaseOrder, Sale, Settings, StockTransaction, User, Vehicle,
];

const migrate = async () => {
  await connectDB();

  await runUnscoped(async () => {
    let unassigned = 0;
    for (const model of SCOPED_MODELS) {
      unassigned += await model.collection.countDocuments({ tenantId: { $exists: false } });
    }
    if (unassigned === 0) {
      console.log('Every record already belongs to a workshop; nothing to assign.');
    } else {
      await assignExistingData();
    }

    const adminEmail = env.seedAdminEmail.trim().toLowerCase();
    const admin = await User.collection.findOneAndUpdate({ email: adminEmail }, { $set: { isPlatformAdmin: true } });
    if (admin) console.log(`${adminEmail} is a platform administrator.`);

    for (const model of [Tenant as mongoose.Model<any>, ...SCOPED_MODELS]) {
      const dropped = await model.syncIndexes();
      if (dropped.length) console.log(`${model.modelName}: dropped old indexes ${dropped.join(', ')}`);
    }
  });

  console.log('Multi-workshop migration complete.');
  await disconnectDB();
};

const assignExistingData = async () => {
    const settings = await Settings.collection.findOne({ tenantId: { $exists: false } });
    const name = process.env.MIGRATION_WORKSHOP_NAME || (settings as any)?.company?.name || 'My Workshop';
    const slug = process.env.MIGRATION_WORKSHOP_SLUG || slugify(name);

    let tenant = await Tenant.findOne({ slug });
    if (!tenant) {
      tenant = await Tenant.create({
        name,
        slug,
        status: 'active',
        plan: 'pro',
        contact: { email: (settings as any)?.company?.email || '', phone: (settings as any)?.company?.phone || '' },
        notes: 'Created by the multi-workshop migration for pre-existing data',
      });
      console.log(`Created workshop "${name}" (${slug}).`);
    } else {
      console.log(`Using existing workshop "${tenant.name}" (${slug}).`);
    }

    for (const model of SCOPED_MODELS) {
      // Raw driver update: tenantId is immutable through Mongoose.
      const result = await model.collection.updateMany({ tenantId: { $exists: false } }, { $set: { tenantId: tenant._id } });
      console.log(`${model.modelName}: ${result.modifiedCount} record(s) assigned.`);
    }

    // Keep only one Settings document per workshop before the unique index is built.
    const extraSettings = await Settings.collection.find({ tenantId: tenant._id }).sort({ updatedAt: -1 }).skip(1).toArray();
    if (extraSettings.length) {
      await Settings.collection.deleteMany({ _id: { $in: extraSettings.map((doc) => doc._id) } });
      console.log(`Settings: removed ${extraSettings.length} duplicate document(s).`);
    }
};

migrate().catch(async (error) => {
  console.error('Multi-workshop migration failed:', error);
  await disconnectDB();
  process.exit(1);
});
