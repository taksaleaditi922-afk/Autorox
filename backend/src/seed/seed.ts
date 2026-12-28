import { connectDB, disconnectDB } from '../config/db.js';
import Tenant from '../models/Tenant.js';
import Settings from '../models/Settings.js';
import User from '../models/User.js';
import Advisor from '../models/Advisor.js';
import Customer from '../models/Customer.js';
import Vehicle from '../models/Vehicle.js';
import JobCard, { JOB_STATUS } from '../models/JobCard.js';
import { generateJobCardNumber } from '../utils/generators.js';
import { runUnscoped, runWithTenant } from '../tenancy/context.js';
import { DEFAULT_SERVICE_TYPES } from '../services/tenantService.js';

// Demo data for local development. Everything lives in one "Demo Workshop"
// (slug `demo`); re-running wipes and refills only that workshop.
const DEMO_SLUG = 'demo';
const DEMO_EMAIL = (process.env.DEMO_ADMIN_EMAIL || 'demo@example.com').toLowerCase();
const DEMO_PASSWORD = process.env.DEMO_ADMIN_PASSWORD || 'demo12345';

const seed = async () => {
  await connectDB();

  const tenant = await runUnscoped(async () => {
    const existing = await Tenant.findOne({ slug: DEMO_SLUG });
    if (existing) return existing;
    const clash = await User.findOne({ email: DEMO_EMAIL });
    if (clash) throw new Error(`${DEMO_EMAIL} already belongs to another workshop. Set DEMO_ADMIN_EMAIL.`);
    return Tenant.create({ name: 'Demo Workshop', slug: DEMO_SLUG, status: 'active', plan: 'pro', contact: { name: 'Demo Admin', email: DEMO_EMAIL } });
  });

  await runWithTenant(tenant._id, () => seedWorkshop());
  await disconnectDB();
  process.exit(0);
};

const seedWorkshop = async () => {
  // Clean this workshop's demo data (idempotent). Scoped by the tenant plugin.
  await Promise.all([
    User.deleteMany({}),
    Advisor.deleteMany({}),
    Customer.deleteMany({}),
    Vehicle.deleteMany({}),
    JobCard.deleteMany({}),
    Settings.deleteMany({}),
  ]);

  await Settings.create({
    company: { name: 'Demo Workshop', phone: '9000000000', address: 'Mumbai' },
    serviceTypes: DEFAULT_SERVICE_TYPES.map((s) => ({ ...s, isActive: true })),
  });

  await User.create({
    name: 'Demo Admin',
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    role: 'Admin',
    isActive: true,
  });
  console.log('Created demo admin:', DEMO_EMAIL, '/', DEMO_PASSWORD);

  // Advisors
  const advisorSeed = [
    { name: 'Mike Johnson', email: 'mike@demo.example.com', phone: '9123456789', specializations: ['Engine Repair', 'Transmission'], availability: 'Free' },
    { name: 'Sara Fernandes', email: 'sara@demo.example.com', phone: '9123456790', specializations: ['Paint', 'Detailing'], availability: 'Busy' },
    { name: 'Rajesh Kumar', email: 'rajesh@demo.example.com', phone: '9123456791', specializations: ['Maintenance', 'Inspection'], availability: 'Free' },
  ];
  const advisors = await Advisor.insertMany(advisorSeed);
  console.log(`Created ${advisors.length} advisors`);

  await User.create({
    name: 'Sara Fernandes',
    username: 'sara',
    email: 'sara@demo.example.com',
    password: 'sara12345',
    role: 'Service Advisor',
    advisorId: advisors[1]._id,
  });

  // Customers
  const customerSeed = [
    { name: 'John Doe', email: 'john@example.com', phone: '9876543210', city: 'Mumbai', state: 'Maharashtra', pincode: '400001', preferredContactMethod: 'Email' },
    { name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543211', city: 'Mumbai', state: 'Maharashtra', pincode: '400050', preferredContactMethod: 'Call' },
    { name: 'Amit Patel', email: 'amit@example.com', phone: '9876543212', city: 'Pune', state: 'Maharashtra', pincode: '411001', preferredContactMethod: 'SMS' },
  ];
  const customers = await Customer.insertMany(customerSeed);
  console.log(`Created ${customers.length} customers`);

  // Vehicles
  const vehicleData = [
    { registrationNumber: 'MH-01-AB-1234', make: 'Maruti', model: 'Swift', year: 2022, color: 'Silver', fuelType: 'Petrol', engineCapacity: '1200cc', odometerReading: 45000, owner: customers[0]._id },
    { registrationNumber: 'MH-12-CD-5678', make: 'Hyundai', model: 'Creta', year: 2021, color: 'White', fuelType: 'Diesel', engineCapacity: '1500cc', odometerReading: 62000, owner: customers[1]._id },
    { registrationNumber: 'MH-14-EF-9101', make: 'Tata', model: 'Nexon', year: 2023, color: 'Blue', fuelType: 'Petrol', engineCapacity: '1200cc', odometerReading: 30000, owner: customers[2]._id },
  ];
  const vehicles = await Vehicle.insertMany(vehicleData);
  console.log(`Created ${vehicles.length} vehicles`);

  // Sample job cards with various statuses/priorities
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const jobCardSeed = [
    {
      vehicle: { registrationNumber: 'MH-01-AB-1234', make: 'Maruti', model: 'Swift', year: 2022, color: 'Silver', fuelType: 'Petrol', odometerReading: 45000 },
      customer: { customerId: customers[0]._id, name: 'John Doe', email: 'john@example.com', phone: '9876543210', address: '123 Main St, Mumbai' },
      service: { type: 'Maintenance', description: 'Periodic 50k service - oil change, filters, brake inspection', priority: 'Medium', estimatedDelivery: new Date(now + 3 * day) },
      advisor: { advisorId: advisors[2]._id, name: 'Rajesh Kumar' },
      status: JOB_STATUS.IN_PROGRESS,
      createdAt: new Date(now - 5 * day),
    },
    {
      vehicle: { registrationNumber: 'MH-12-CD-5678', make: 'Hyundai', model: 'Creta', year: 2021, color: 'White', fuelType: 'Diesel', odometerReading: 62000 },
      customer: { customerId: customers[1]._id, name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543211', address: '42 Bandra, Mumbai' },
      service: { type: 'Repair', description: 'AC compressor not cooling - inspect and replace if required', priority: 'Urgent', estimatedDelivery: new Date(now + 1 * day) },
      insurance: { isClaim: true, companyName: 'XYZ Insurance', claimNumber: 'CLM-2026-001', accidentDate: new Date(now - 2 * day), accidentDescription: 'Front impact collision' },
      advisor: { advisorId: advisors[0]._id, name: 'Mike Johnson' },
      status: JOB_STATUS.PENDING_APPROVAL,
      createdAt: new Date(now - 2 * day),
    },
    {
      vehicle: { registrationNumber: 'MH-14-EF-9101', make: 'Tata', model: 'Nexon', year: 2023, color: 'Blue', fuelType: 'Petrol', odometerReading: 30000 },
      customer: { customerId: customers[2]._id, name: 'Amit Patel', email: 'amit@example.com', phone: '9876543212', address: '88 FC Road, Pune' },
      service: { type: 'Paint', description: 'Front bumper repaint and scratch removal on passenger door', priority: 'Low', estimatedDelivery: new Date(now - 1 * day), actualDelivery: new Date(now - 2 * day) },
      advisor: { advisorId: advisors[1]._id, name: 'Sara Fernandes' },
      status: JOB_STATUS.DELIVERED,
      createdAt: new Date(now - 10 * day),
    },
  ];

  let i = 0;
  for (const data of jobCardSeed) {
    const card = new JobCard({
      ...data,
      jobCardNumber: generateJobCardNumber(),
      statusHistory: [{ status: data.status, changedBy: 'seed', changedAt: new Date(), notes: 'Seed data' }],
      audit: [{ action: 'Created (seed)', by: 'seed', at: new Date() }],
    });
    await card.save();
    const ci = i;
    const cu = customers[ci];
    const v = vehicles[ci];
    await Customer.findByIdAndUpdate(cu._id, {
      $inc: { totalJobCards: 1 },
      lastServiceDate: data.service.actualDelivery || data.createdAt,
    });
    if (v) {
      v.serviceHistory.push(card._id);
      v.totalServiceCount = 1;
      v.lastServiceDate = new Date();
      await v.save();
    }
    i += 1;
  }
  console.log(`Created ${jobCardSeed.length} sample job cards`);

  console.log('Seed complete.');
};

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});