import { describe, expect, it } from 'vitest';
import { lineUnitFor, toCatalogPart } from './inventoryCatalogService.js';
import { inventoryQuantities, issuedFromLines, linesFromIssued } from './inventoryStockService.js';

describe('inventory parts in the catalogue', () => {
  it('turns an inventory item into a catalogue part with live stock', () => {
    const part = toCatalogPart({
      _id: '64b0000000000000000000aa',
      productName: 'Brake pad set',
      productCode: 'BP-101',
      brand: 'Bosch',
      category: 'Brakes',
      hsn: '8708',
      pricing: { sellingPrice: 1450, tax: 28 },
      inventory: { quantity: 6, unit: 'Set' },
    });
    expect(part).toEqual({
      id: '64b0000000000000000000aa', name: 'Brake pad set', partNumber: 'BP-101', brand: 'Bosch', category: 'Brakes',
      hsnCode: '8708', unit: 'set', rate: 1450, taxType: 'GST', taxRate: 28, stock: 6, source: 'inventory',
    });
  });

  it('follows the sale tax set on the item', () => {
    expect(toCatalogPart({ _id: 'x', productName: 'A', pricing: { saleTaxType: 'NONE', tax: 18 } })).toMatchObject({ taxType: 'None', taxRate: 0 });
    expect(toCatalogPart({ _id: 'x', productName: 'A', pricing: { saleTaxType: 'IGST', saleTaxPercent: 12 } })).toMatchObject({ taxType: 'IGST', taxRate: 12 });
    expect(toCatalogPart({ _id: 'x', productName: 'A' })).toMatchObject({ taxType: 'GST', taxRate: 18, rate: 0, stock: 0 });
  });

  it('maps free-text stock units onto line units', () => {
    expect(lineUnitFor('Units')).toBe('nos');
    expect(lineUnitFor('Litre')).toBe('ltr');
    expect(lineUnitFor('LTRS')).toBe('ltr');
    expect(lineUnitFor('kgs')).toBe('kg');
    expect(lineUnitFor('Pair')).toBe('pair');
    expect(lineUnitFor('')).toBe('nos');
  });
});

describe('which counter sale lines take stock', () => {
  it('counts only part lines picked from inventory, adding up repeats', () => {
    const id = '64b0000000000000000000aa';
    const needs = inventoryQuantities([
      { type: 'part', catalogId: id, qty: 2 },
      { type: 'part', catalogId: id, qty: 1.5 },
      { type: 'part', catalogId: 'part-001', qty: 4 }, // old sample catalogue id
      { type: 'part', qty: 1 }, // typed in by hand
      { type: 'labour', catalogId: id, qty: 1 },
      { type: 'part', catalogId: id, qty: 0 },
      { type: 'part', catalogId: id, qty: 3, isPackageHeader: true },
    ]);
    expect([...needs.entries()]).toEqual([[id, 3.5]]);
  });

  it('stores what a delivered job card took and turns it back into lines', () => {
    const a = '64b0000000000000000000aa';
    const b = '64b0000000000000000000bb';
    const issued = issuedFromLines([
      { type: 'part', catalogId: a, qty: 2 },
      { type: 'service', catalogId: 'svc-1', qty: 1 },
      { type: 'part', catalogId: b, qty: 1 },
      { type: 'part', catalogId: a, qty: 1 },
    ]);
    expect(issued).toEqual([{ productId: a, qty: 3 }, { productId: b, qty: 1 }]);
    expect([...inventoryQuantities(linesFromIssued(issued)).entries()]).toEqual([[a, 3], [b, 1]]);
    expect(linesFromIssued(undefined)).toEqual([]);
  });
});
