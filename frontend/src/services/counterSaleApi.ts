import api from './api';
import { createEmptyJobCardForm, createLineItem, type JobCardFormState } from '../utils/jobCard';

/** Payment choices, matching the wizard's advance payment dialog. */
export const COUNTER_PAYMENT_METHODS = ['Cash', 'UPI', 'Credit/Debit', 'Net Banking', 'Cheque'];

/** Server payment states and how the Counter Sale page names them. */
export const SALE_PAYMENT_LABELS: Record<string, string> = {
  Paid: 'Paid',
  Pending: 'Part Paid',
  Invoice: 'Not Paid',
  Cancelled: 'Cancelled',
};

export interface SaleListResult {
  data: any[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface CounterSalePayment {
  paidInFull: boolean;
  method: string;
}

export const errorMessage = (err: any, fallback: string): string =>
  err?.response?.data?.error || err?.response?.data?.message || fallback;

export async function listSales(params: Record<string, unknown>): Promise<SaleListResult> {
  const res = await api.get('/sales', { params });
  return { data: res.data?.data || [], pagination: res.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 } };
}

export async function getSale(id: string): Promise<any> {
  const res = await api.get(`/sales/${id}`);
  return res.data?.data;
}

export async function saveCounterSale(id: string | null, form: JobCardFormState, payment: CounterSalePayment): Promise<any> {
  const payload = buildCounterSalePayload(form, payment);
  const res = id ? await api.put(`/sales/${id}/counter-sale`, payload) : await api.post('/sales/counter-sale', payload);
  return res.data?.data;
}

export async function recordSalePayment(id: string, amount: number, method: string): Promise<any> {
  const res = await api.post(`/sales/${id}/payment`, { amount, method });
  return res.data?.data;
}

export async function cancelSale(id: string): Promise<any> {
  const res = await api.patch(`/sales/${id}/status`, { status: 'Cancelled' });
  return res.data?.data;
}

/**
 * Every payment taken in the wizard: the advance on step 1 (or the single
 * advance field) plus the advances list. Same sources as computeOrderSummary.
 */
export function collectAdvances(form: JobCardFormState) {
  const firstAmount = Number(form.advance?.amount) || Number(form.intake?.advanceAmount) || 0;
  const first = firstAmount > 0 ? [{
    amount: firstAmount,
    paymentMode: Number(form.advance?.amount) ? form.advance.paymentMode : form.intake?.advancePaymentMode || 'Cash',
    reference: Number(form.advance?.amount) ? form.advance.reference : '',
    recordedAt: new Date().toISOString(),
    recordedBy: '',
  }] : [];
  return [...first, ...(form.advances || [])];
}

/** What the server needs from the wizard. It recalculates every amount itself. */
export function buildCounterSalePayload(form: JobCardFormState, payment: CounterSalePayment) {
  return {
    customer: {
      name: form.customer.name,
      phone: form.customer.phone,
      email: form.customer.email,
      address: form.customer.address,
      gstNumber: form.customer.gstNumber,
    },
    vehicle: {
      type: form.vehicleType,
      registrationNumber: form.vehicle.registrationNumber,
      make: form.vehicle.brand,
      model: form.vehicle.model,
    },
    lineItems: form.lineItems,
    orderSummary: {
      discount: form.orderSummary.discount,
      couponDiscount: form.orderSummary.couponDiscount,
      loyaltyRedeemed: form.orderSummary.loyaltyRedeemed,
      loyaltyDiscount: form.orderSummary.loyaltyDiscount,
      remarks: form.orderSummary.remarks,
    },
    advances: collectAdvances(form),
    payment,
    notes: form.notes,
  };
}

/** Reopen a saved counter sale in the wizard. */
export function mapSaleToForm(sale: any): JobCardFormState {
  const base = createEmptyJobCardForm();
  const c = sale?.customer || {};
  const v = sale?.vehicle || {};
  const s = sale?.orderSummary || {};
  const amount = (value: unknown) => (Number(value) > 0 ? String(value) : '');
  return {
    ...base,
    vehicleType: v.type || base.vehicleType,
    vehicle: { ...base.vehicle, registrationNumber: v.registrationNumber || '', brand: v.make || '', model: v.model || '' },
    customer: { ...base.customer, name: c.name || '', phone: c.phone || '', email: c.email || '', address: c.address || '', gstNumber: c.gstNumber || '' },
    lineItems: (sale?.lineItems || []).map((line: any) => createLineItem({
      catalogId: line.catalogId,
      name: line.name,
      type: line.type,
      description: line.description,
      hsnSacCode: line.hsnSacCode,
      partNumber: line.partNumber,
      brand: line.brand,
      unit: line.unit,
      qty: Number(line.qty) || 0,
      price: Number(line.price) || 0,
      taxType: line.taxType,
      taxRate: Number(line.taxRate) || 0,
      discountType: line.discountType,
      discountValue: Number(line.discountValue) || 0,
      packageId: line.packageId,
      packageName: line.packageName,
      isPackageHeader: Boolean(line.isPackageHeader),
      coreItem: Boolean(line.coreItem),
      stockAvailable: line.stockAvailable ?? null,
    } as any)),
    orderSummary: {
      ...base.orderSummary,
      discount: amount(s.discount),
      couponDiscount: amount(s.couponDiscount),
      loyaltyRedeemed: Boolean(s.loyaltyRedeemed),
      loyaltyDiscount: amount(s.loyaltyDiscount),
      remarks: s.remarks || '',
    },
    advances: (sale?.payment?.paymentHistory || []).map((entry: any) => ({
      amount: Number(entry.amount) || 0,
      paymentMode: entry.method || 'Cash',
      reference: entry.notes || '',
      recordedAt: entry.paidAt || new Date().toISOString(),
      recordedBy: entry.paidBy || '',
    })),
    notes: sale?.notes || '',
  };
}
