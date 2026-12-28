// ---------------------------------------------------------------------------
// The "Parts" tab of the catalogue in job cards, estimates and counter sales:
// the workshop's own inventory, with live stock.
//
// A part line added from here keeps the product id as its catalogId, which is
// how counter sales know which inventory item to take stock from.
// ---------------------------------------------------------------------------

import Product from '../models/Product.js';
import { LINE_UNITS } from '../utils/jobCardMath.js';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Inventory units are free text ("Units", "Litre", "Pcs"); line items use a fixed list. */
export function lineUnitFor(unit: unknown): string {
  const u = String(unit || '').trim().toLowerCase();
  if (LINE_UNITS.includes(u)) return u;
  if (/^(l|lt|ltr|ltrs|litre|litres|liter|liters)$/.test(u)) return 'ltr';
  if (/^(kg|kgs|kilo|kilogram|kilograms)$/.test(u)) return 'kg';
  if (/^(g|gm|gms|gram|grams)$/.test(u)) return 'gm';
  if (/^sets?$/.test(u)) return 'set';
  if (/^pairs?$/.test(u)) return 'pair';
  return 'nos';
}

/** An inventory product as a catalogue part. */
export function toCatalogPart(p: any) {
  const pricing = p?.pricing || {};
  const saleTax = pricing.saleTaxType;
  const taxRate = saleTax === 'NONE' ? 0 : Number(pricing.saleTaxPercent ?? pricing.tax ?? 18) || 0;
  return {
    id: String(p._id),
    name: p.productName,
    partNumber: p.productCode || '',
    brand: p.brand || '',
    category: p.category || '',
    hsnCode: p.hsn || '',
    unit: lineUnitFor(p.inventory?.unit),
    rate: Number(pricing.sellingPrice) || 0,
    taxType: taxRate === 0 ? 'None' : saleTax === 'IGST' ? 'IGST' : 'GST',
    taxRate,
    stock: Number(p.inventory?.quantity) || 0,
    source: 'inventory',
  };
}

// GET /api/estimates/catalog/parts?q=&category=&brand=&minPrice=&maxPrice=&vehicleType=&page=&limit=
export async function searchInventoryParts(filters: any = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(Math.max(1, parseInt(filters.limit, 10) || 10), 50);
  const live = { isActive: { $ne: false }, deletedAt: null };
  const and: Record<string, unknown>[] = [live];

  const q = String(filters.q || '').trim();
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    and.push({ $or: [{ productName: rx }, { productCode: rx }, { brand: rx }, { category: rx }, { hsn: rx }, { barcode: rx }] });
  }
  if (filters.category) and.push({ category: String(filters.category) });
  if (filters.brand) and.push({ brand: String(filters.brand) });
  const min = filters.minPrice === undefined || filters.minPrice === '' ? null : Number(filters.minPrice);
  const max = filters.maxPrice === undefined || filters.maxPrice === '' ? null : Number(filters.maxPrice);
  if (min !== null && Number.isFinite(min)) and.push({ 'pricing.sellingPrice': { $gte: min } });
  if (max !== null && Number.isFinite(max)) and.push({ 'pricing.sellingPrice': { $lte: max } });
  // Parts marked for the other vehicle type are hidden; unmarked parts fit both.
  if (filters.vehicleType === '2W' || filters.vehicleType === '4W') {
    and.push({ $or: [{ vehicleType: filters.vehicleType }, { vehicleType: null }] });
  }
  const match = { $and: and };

  const [rows, total, categories, brands] = await Promise.all([
    Product.find(match).sort({ productName: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(match),
    Product.distinct('category', live),
    Product.distinct('brand', live),
  ]);
  const clean = (values: unknown[]) => values.map((v) => String(v || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b));

  return {
    success: true,
    data: rows.map(toCatalogPart),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    facets: { categories: clean(categories), brands: clean(brands) },
  };
}
