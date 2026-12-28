export const UNITS = ['Pcs', 'Ltrs', 'Kg', 'Set', 'Box', 'Pair', 'Hour', 'Job', 'Other'];

export const TAX_RATES = [0, 5, 12, 18, 28];

export const BOOKING_SOURCES = [
  'Walk-in',
  'Phone',
  'Website',
  'WhatsApp',
  'Existing Customer',
  'Referral',
  'Social Media',
  'Campaign',
  'Other',
];

export const INSPECTION_TEMPLATE = [
  {
    id: 'road-test',
    name: 'Road Test',
    description: 'Behaviour of the vehicle while driving',
    items: [
      'Engine Performance',
      'Steering',
      'Brakes',
      'Gearbox / Transmission',
      'Clutch',
      'Vehicle Noise',
      'Acceleration',
      'Ride Quality',
    ],
  },
  {
    id: 'exterior-interior',
    name: 'Exterior / Interior',
    description: 'Body, lights, cabin and comfort features',
    items: [
      'Body Panels',
      'Paint',
      'Front Lights',
      'Rear Lights',
      'Indicators',
      'Wipers',
      'Horn',
      'AC',
      'Dashboard',
      'Warning Lights',
      'Seats',
      'Mirrors',
      'Glass / Windshield',
      'Central Locking',
    ],
  },
  {
    id: 'mechanical',
    name: 'Mechanical',
    description: 'Fluids, filters, suspension and running gear',
    items: [
      'Engine Oil',
      'Coolant',
      'Brake Fluid',
      'Battery',
      'Air Filter',
      'Oil Filter',
      'Fuel Filter',
      'Suspension',
      'Tyres',
      'Exhaust',
      'Belts',
      'Hoses',
    ],
  },
];

interface CatalogService {
  id: string;
  name: string;
  category: string;
  description?: string;
  rate: number;
  unit: string;
  taxRate: number;
  hsnSacCode?: string;
  vehicleTypes?: ('2W' | '4W')[];
}

interface PackageContent {
  name: string;
  type: 'service' | 'part' | 'labour';
  quantity: number;
  rate: number;
  taxRate: number;
}

interface CatalogPackage {
  id: string;
  name: string;
  description?: string;
  price: number;
  taxRate: number;
  contents: PackageContent[];
  vehicleTypes?: ('2W' | '4W')[];
}

interface CatalogPart {
  id: string;
  name: string;
  partNumber: string;
  brand: string;
  category?: string;
  hsnCode: string;
  unit: string;
  rate: number;
  taxRate: number;
  stock?: number;
}

interface CatalogLabour {
  id: string;
  description: string;
  sacCode: string;
  unit: string;
  rate: number;
  taxRate: number;
}

export const SERVICE_CATALOG: CatalogService[] = [
  { id: 'svc-brake-pad', name: 'Brake Pad Replacement', category: 'Brakes', rate: 2500, unit: 'Job', taxRate: 18, hsnSacCode: '998714', description: 'Replace front/rear brake pads and clean calipers' },
  { id: 'svc-brake-clean', name: 'Brake Cleaning', category: 'Brakes', rate: 850, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-brake-inspect', name: 'Brake Inspection', category: 'Brakes', rate: 400, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-engine-oil', name: 'Engine Oil Change', category: 'Maintenance', rate: 1200, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-general-service', name: 'General Service', category: 'Maintenance', rate: 4500, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-ac-service', name: 'AC Service & Gas Top-up', category: 'Comfort', rate: 3200, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-wheel-align', name: 'Wheel Alignment', category: 'Suspension', rate: 900, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-wheel-balance', name: 'Wheel Balancing', category: 'Suspension', rate: 700, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-suspension', name: 'Suspension Overhaul', category: 'Suspension', rate: 6800, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-clutch', name: 'Clutch Overhaul', category: 'Transmission', rate: 7500, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-diagnostic', name: 'Computerised Diagnostics', category: 'Electrical', rate: 1500, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-battery', name: 'Battery Replacement', category: 'Electrical', rate: 650, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-denting', name: 'Denting & Painting — Panel', category: 'Bodywork', rate: 5500, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-wash', name: 'Full Body Wash & Detailing', category: 'Detailing', rate: 1200, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-ceramic', name: 'Ceramic Coating', category: 'Detailing', rate: 18000, unit: 'Job', taxRate: 18, hsnSacCode: '998714' },
  { id: 'svc-chain', name: 'Chain Lubrication & Adjustment', category: 'Two Wheeler', rate: 350, unit: 'Job', taxRate: 18, hsnSacCode: '998714', vehicleTypes: ['2W'] },
];

export const PACKAGE_CATALOG: CatalogPackage[] = [
  {
    id: 'pkg-general',
    name: 'General Service Package',
    description: 'Periodic maintenance for petrol vehicles up to 10 years old',
    price: 4999,
    taxRate: 18,
    contents: [
      { name: 'Engine Oil Change', type: 'service', quantity: 1, rate: 1200, taxRate: 18 },
      { name: 'Oil Filter', type: 'part', quantity: 1, rate: 550, taxRate: 18 },
      { name: 'Air Filter Inspection', type: 'service', quantity: 1, rate: 250, taxRate: 18 },
      { name: 'Brake Inspection', type: 'service', quantity: 1, rate: 400, taxRate: 18 },
      { name: 'Car Wash', type: 'service', quantity: 1, rate: 600, taxRate: 18 },
    ],
  },
  {
    id: 'pkg-monsoon',
    name: 'Monsoon Care Package',
    description: 'Wiper, brake and underbody protection check',
    price: 3499,
    taxRate: 18,
    contents: [
      { name: 'Wiper Blade Replacement', type: 'part', quantity: 2, rate: 450, taxRate: 18 },
      { name: 'Brake Fluid Top-up', type: 'service', quantity: 1, rate: 650, taxRate: 18 },
      { name: 'Anti-rust Coating', type: 'service', quantity: 1, rate: 1800, taxRate: 18 },
    ],
  },
  {
    id: 'pkg-ac',
    name: 'Summer AC Package',
    description: 'Complete AC service with cabin filter replacement',
    price: 4299,
    taxRate: 18,
    contents: [
      { name: 'AC Gas Top-up', type: 'service', quantity: 1, rate: 2400, taxRate: 18 },
      { name: 'Cabin Filter', type: 'part', quantity: 1, rate: 900, taxRate: 18 },
      { name: 'AC Vent Cleaning', type: 'service', quantity: 1, rate: 800, taxRate: 18 },
    ],
  },
];

export const PART_CATALOG: CatalogPart[] = [
  { id: 'part-bp-front', name: 'Brake Pad Set — Front', partNumber: 'BP-2210-F', brand: 'Bosch', category: 'Brakes', hsnCode: '8708', unit: 'Set', rate: 1850, taxRate: 18, stock: 24 },
  { id: 'part-bp-rear', name: 'Brake Pad Set — Rear', partNumber: 'BP-3315-R', brand: 'Bosch', category: 'Brakes', hsnCode: '8708', unit: 'Set', rate: 1650, taxRate: 18, stock: 18 },
  { id: 'part-brake-disc', name: 'Brake Disc Rotor', partNumber: 'BD-9910', brand: 'TRW', category: 'Brakes', hsnCode: '8708', unit: 'Pcs', rate: 3200, taxRate: 18, stock: 8 },
  { id: 'part-oil-filter', name: 'Oil Filter', partNumber: 'OF-4412', brand: 'Mahle', category: 'Filters', hsnCode: '8421', unit: 'Pcs', rate: 550, taxRate: 18, stock: 46 },
  { id: 'part-air-filter', name: 'Air Filter', partNumber: 'AF-7702', brand: 'Mahle', category: 'Filters', hsnCode: '8421', unit: 'Pcs', rate: 780, taxRate: 18, stock: 32 },
  { id: 'part-fuel-filter', name: 'Fuel Filter', partNumber: 'FF-1188', brand: 'Filtron', category: 'Filters', hsnCode: '8421', unit: 'Pcs', rate: 980, taxRate: 18, stock: 12 },
  { id: 'part-cabin-filter', name: 'Cabin Air Filter', partNumber: 'CF-5567', brand: 'Valeo', category: 'Filters', hsnCode: '8421', unit: 'Pcs', rate: 900, taxRate: 18, stock: 20 },
  { id: 'part-engine-oil-4', name: 'Engine Oil 5W-30 (4L)', partNumber: 'EO-5W30-4', brand: 'Castrol', category: 'Oils & Fluids', hsnCode: '2710', unit: 'Ltrs', rate: 2400, taxRate: 18, stock: 40 },
  { id: 'part-coolant', name: 'Radiator Coolant (1L)', partNumber: 'RC-1000', brand: 'Castrol', category: 'Oils & Fluids', hsnCode: '3820', unit: 'Ltrs', rate: 420, taxRate: 18, stock: 55 },
  { id: 'part-brake-fluid', name: 'Brake Fluid DOT-4 (500ml)', partNumber: 'BF-DOT4', brand: 'Bosch', category: 'Oils & Fluids', hsnCode: '3819', unit: 'Ltrs', rate: 380, taxRate: 18, stock: 34 },
  { id: 'part-battery', name: 'Battery 45Ah', partNumber: 'BAT-45', brand: 'Exide', category: 'Electrical', hsnCode: '8507', unit: 'Pcs', rate: 6400, taxRate: 18, stock: 9 },
  { id: 'part-spark-plug', name: 'Spark Plug — Iridium', partNumber: 'SP-IR9', brand: 'NGK', category: 'Electrical', hsnCode: '8511', unit: 'Pcs', rate: 780, taxRate: 18, stock: 60 },
  { id: 'part-headlamp', name: 'Headlamp Bulb H4', partNumber: 'HL-H4', brand: 'Philips', category: 'Lighting', hsnCode: '8539', unit: 'Pcs', rate: 640, taxRate: 18, stock: 28 },
  { id: 'part-wiper', name: 'Wiper Blade 22"', partNumber: 'WB-22', brand: 'Valeo', category: 'Wipers', hsnCode: '8512', unit: 'Pair', rate: 890, taxRate: 18, stock: 22 },
  { id: 'part-shock-front', name: 'Shock Absorber — Front', partNumber: 'SA-4401', brand: 'Monroe', category: 'Suspension', hsnCode: '8708', unit: 'Pair', rate: 5600, taxRate: 18, stock: 6 },
  { id: 'part-belt', name: 'Drive Belt', partNumber: 'DB-2200', brand: 'Gates', category: 'Belts & Hoses', hsnCode: '4010', unit: 'Pcs', rate: 1450, taxRate: 18, stock: 14 },
];

export const LABOUR_CATALOG: CatalogLabour[] = [
  { id: 'lab-general', description: 'General Labour — per hour', sacCode: '998714', unit: 'Hour', rate: 650, taxRate: 18 },
  { id: 'lab-technician', description: 'Senior Technician — per hour', sacCode: '998714', unit: 'Hour', rate: 950, taxRate: 18 },
  { id: 'lab-denting', description: 'Denting & Painting Labour', sacCode: '998714', unit: 'Job', rate: 3200, taxRate: 18 },
  { id: 'lab-electrical', description: 'Auto Electrical Labour', sacCode: '998714', unit: 'Job', rate: 1500, taxRate: 18 },
  { id: 'lab-washing', description: 'Washing & Detailing Labour', sacCode: '998714', unit: 'Job', rate: 500, taxRate: 18 },
  { id: 'lab-outdoor', description: 'Outdoor / Roadside Assistance', sacCode: '998714', unit: 'Job', rate: 1200, taxRate: 18 },
];
