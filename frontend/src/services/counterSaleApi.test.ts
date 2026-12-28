import { describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } }));
import { buildCounterSalePayload, collectAdvances, mapSaleToForm } from './counterSaleApi';
import { createEmptyJobCardForm, createLineItem } from '../utils/jobCard';

const savedSale = {
  _id: 's1',
  billNumber: 'CS-2627-00007',
  source: 'counter-sale',
  customer: { name: 'Asha', phone: '9876543210', email: 'a@x.in', address: 'MG Road', gstNumber: '29ABCDE1234F1Z5' },
  vehicle: { type: '2W', registrationNumber: 'KA01AB1234', make: 'Honda', model: 'Activa' },
  lineItems: [
    { name: 'Engine oil', type: 'part', qty: 1, price: 450, taxType: 'GST', taxRate: 18, discountType: 'percent', discountValue: 10, partNumber: 'EO-1', total: 477.9 },
  ],
  orderSummary: { discount: 20, couponDiscount: 0, loyaltyRedeemed: true, loyaltyDiscount: 15, remarks: 'Regular' },
  payment: { status: 'Pending', paymentHistory: [{ amount: 100, method: 'UPI', notes: 'txn-9', paidAt: '2026-12-28T10:00:00.000Z', paidBy: 'Ravi' }] },
  notes: 'Call when ready',
};

describe('counter sale API helpers', () => {
  it('reopens a saved bill in the wizard and sends it back unchanged', () => {
    const form = mapSaleToForm(savedSale);
    expect(form.customer).toMatchObject(savedSale.customer);
    expect(form.vehicleType).toBe('2W');
    expect(form.vehicle).toMatchObject({ registrationNumber: 'KA01AB1234', brand: 'Honda', model: 'Activa' });
    expect(form.lineItems[0]).toMatchObject({ name: 'Engine oil', qty: 1, price: 450, discountType: 'percent', discountValue: 10, partNumber: 'EO-1' });
    expect(form.orderSummary).toMatchObject({ discount: '20', loyaltyRedeemed: true, loyaltyDiscount: '15', couponDiscount: '' });
    expect(form.advances).toEqual([{ amount: 100, paymentMode: 'UPI', reference: 'txn-9', recordedAt: '2026-12-28T10:00:00.000Z', recordedBy: 'Ravi' }]);

    const payload = buildCounterSalePayload(form, { paidInFull: false, method: 'Cash' });
    expect(payload.customer).toEqual(savedSale.customer);
    expect(payload.vehicle).toEqual({ type: '2W', registrationNumber: 'KA01AB1234', make: 'Honda', model: 'Activa' });
    expect(payload.lineItems[0]).toMatchObject({ name: 'Engine oil', price: 450, taxRate: 18 });
    expect(payload.orderSummary).toMatchObject({ discount: '20', loyaltyRedeemed: true, loyaltyDiscount: '15' });
    // The earlier payment is sent once, not duplicated.
    expect(payload.advances).toHaveLength(1);
    expect(payload.payment).toEqual({ paidInFull: false, method: 'Cash' });
    expect(payload.notes).toBe('Call when ready');
  });

  it('includes the advance taken on the first step', () => {
    const form = createEmptyJobCardForm();
    form.lineItems = [createLineItem({ name: 'Bulb', qty: 1, price: 100 })];
    form.intake = { ...form.intake, advanceAmount: '50', advancePaymentMode: 'Cheque' };
    form.advances = [{ amount: 20, paymentMode: 'UPI', reference: '', recordedAt: '2026-12-28T00:00:00.000Z', recordedBy: 'Ravi' }];
    const advances = collectAdvances(form);
    expect(advances.map((a) => [a.amount, a.paymentMode])).toEqual([[50, 'Cheque'], [20, 'UPI']]);
  });
});
