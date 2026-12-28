import env from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import Tenant from '../models/Tenant.js';
import User from '../models/User.js';
import { runUnscoped } from '../tenancy/context.js';
import { createWorkshop } from '../services/tenantService.js';

// Create the platform operator: a workshop of its own plus an Admin account
// flagged as platform administrator (opens /platform in the app). Existing
// accounts are left unchanged apart from granting the platform flag.
const seedAdmin = async () => {
  try {
    await connectDB();
    const email = env.seedAdminEmail.trim().toLowerCase();

    const existing = await runUnscoped(() => User.findOne({ email }));
    if (existing) {
      if (!existing.isPlatformAdmin) {
        await runUnscoped(() => User.updateOne({ _id: existing._id }, { $set: { isPlatformAdmin: true } }));
        console.log(`Account ${email} already existed; granted platform administrator access.`);
      } else {
        console.log(`Account ${email} already exists; left unchanged.`);
      }
      return;
    }

    if (!env.seedAdminPassword || env.seedAdminPassword.length < 8) {
      throw new Error('Set SEED_ADMIN_PASSWORD (at least 8 characters) in backend/.env first.');
    }

    const { tenant, user } = await createWorkshop({
      workshopName: env.seedWorkshopName,
      name: 'Platform Admin',
      email,
      password: env.seedAdminPassword,
      status: 'active',
      plan: 'pro',
    });
    await runUnscoped(async () => {
      await User.updateOne({ _id: user._id }, { $set: { isPlatformAdmin: true } });
      await Tenant.updateOne({ _id: tenant._id }, { $set: { notes: 'Platform operator workshop' } });
    });
    console.log(`Created platform administrator ${email} in workshop "${tenant.name}".`);
  } finally {
    await disconnectDB();
  }
};

seedAdmin().catch((error) => {
  console.error('Admin setup failed:', error.message);
  process.exitCode = 1;
});
