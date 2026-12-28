import { describe, expect, it } from 'vitest';
import { buildCounterSale, financialYearCode } from './saleService.js';
import { computeJobCardTotals } from '../utils/jobCardMath.js';

const actor = { _id: '64b000000000000000000001', name: 'Ravi' };
const customer = { name: 'Asha', phone: '98765 43210' };
const lines = [
  { name: 'Engine oil 5W-30', type: 'part', qty: 2, price: 450, taxType: 'GST', taxRate: 18 },
  { name: 'Oil change labour', type: 'labour', qty: 1, price: 300, taxType: 'GST', taxRate: 18, discountType: 'percent', discountValue: 10 },
];

describe('counter sale bills', () => {
  it('prices lines with the job card engine, so the bill matches the wizard', () => {
    const sale = buildCounterSale({ customer, lineItems: lines, orderSummary: { discount: 100 } }, actor);
    const expected = computeJobCardTotals({ lineItems: lines, discount: 100 });
    expect(sale.billing.grandTotal).toBe(expected.grandTotal);
    expect(sale.billing.taxAmount).toBe(expected.tax);
    expect(sale.billing.subtotal).toBe(1200);
    expect(sale.billing.lineDiscount).toBe(30);
    expect(sale.billing.discountAmount).toBe(130);
    expect(sale.lineItems).toHaveLength(2);
    expect(sale.lineItems[0]).toMatchObject({ name: 'Engine oil 5W-30', subtotal: 900, total: 1062 });
    expect(sale.source).toBe('counter-sale');
    expect(sale.items).toEqual([]);
  });

  it('takes coupon and loyalty discounts off the grand total, like calculatePayableTotal', () => {
    const plain = buildCounterSale({ customer, lineItems: lines }, actor);
    const discounted = buildCounterSale({ customer, lineItems: lines, orderSummary: { couponDiscount: 50, loyaltyRedeemed: true, loyaltyDiscount: 25 } }, actor);
    expect(discounted.billing.grandTotal).toBe(Math.round((plain.billing.grandTotal - 75) * 100) / 100);
    // Loyalty only counts when it was redeemed.
    const notRedeemed = buildCounterSale({ customer, lineItems: lines, orderSummary: { loyaltyRedeemed: false, loyaltyDiscount: 25 } }, actor);
    expect(notRedeemed.billing.grandTotal).toBe(plain.billing.grandTotal);
  });

  it('records a full payment at the counter on top of any advance', () => {
    const sale = buildCounterSale({
      customer,
      lineItems: [{ name: 'Wiper blade', qty: 1, price: 500 }],
      advances: [{ amount: 200, paymentMode: 'UPI', reference: 'txn-1' }],
      payment: { paidInFull: true, method: 'Cash' },
    }, actor);
    expect(sale.billing.grandTotal).toBe(500);
    expect(sale.payment).toMatchObject({ status: 'Paid', amountPaid: 500, balance: 0, method: 'Cash' });
    expect(sale.payment.paymentHistory.map((p: any) => [p.amount, p.method])).toEqual([[200, 'UPI'], [300, 'Cash']]);
    expect(sale.payment.paidDate).toBeInstanceOf(Date);
  });

  it('leaves a bill unpaid or part paid when the customer has not paid in full', () => {
    const unpaid = buildCounterSale({ customer, lineItems: [{ name: 'Bulb', qty: 2, price: 100 }], payment: { paidInFull: false } }, actor);
    expect(unpaid.payment).toMatchObject({ status: 'Invoice', amountPaid: 0, balance: 200, paidDate: null });

    const part = buildCounterSale({ customer, lineItems: [{ name: 'Bulb', qty: 2, price: 100 }], advances: [{ amount: 50, paymentMode: 'Net Banking' }] }, actor);
    expect(part.payment).toMatchObject({ status: 'Pending', amountPaid: 50, balance: 150, method: 'Net Banking' });
  });

  it('never trusts amounts or payment methods sent by the browser', () => {
    const sale = buildCounterSale({
      customer,
      lineItems: [{ name: 'Filter', qty: 1, price: 100, total: 1, subtotal: 1, taxAmount: 0 }],
      advances: [{ amount: -50 }, { amount: 'abc' }, { amount: 20, paymentMode: 'Bitcoin' }],
      billing: { grandTotal: 1 },
    }, actor);
    expect(sale.billing.grandTotal).toBe(100);
    expect(sale.lineItems[0].total).toBe(100);
    expect(sale.payment.paymentHistory).toEqual([expect.objectContaining({ amount: 20, method: 'Cash' })]);
  });

  it('rejects a bill without a customer, phone number or items', () => {
    expect(() => buildCounterSale({ customer: { phone: '9876543210' }, lineItems: lines }, actor)).toThrow('Customer name is required');
    expect(() => buildCounterSale({ customer: { name: 'A', phone: '12345' }, lineItems: lines }, actor)).toThrow('phone');
    expect(() => buildCounterSale({ customer, lineItems: [] }, actor)).toThrow('Add at least one item');
    expect(() => buildCounterSale({ customer, lineItems: [{ name: 'Zero', qty: 0, price: 10 }] }, actor)).toThrow('Add at least one item');
  });

  it('keeps the vehicle only when one was entered', () => {
    expect(buildCounterSale({ customer, lineItems: lines }, actor).vehicle).toBeNull();
    const sale = buildCounterSale({ customer, lineItems: lines, vehicle: { type: '4W', registrationNumber: 'ka01ab1234', make: 'Maruti', model: 'Swift' } }, actor);
    expect(sale.vehicle).toEqual({ type: '4W', registrationNumber: 'KA01AB1234', make: 'Maruti', model: 'Swift' });
  });

  it('numbers bills by Indian financial year (April to March)', () => {
    expect(financialYearCode(new Date(2026, 11, 28))).toBe('2627');
    expect(financialYearCode(new Date(2027, 2, 31))).toBe('2627');
    expect(financialYearCode(new Date(2027, 3, 1))).toBe('2728');
  });
});
