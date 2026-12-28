// ---------------------------------------------------------------------------
// Stock movements caused by bills and job cards.
//
// A counter sale takes its parts out of stock when it is saved; a job card
// takes them out when the vehicle is delivered. Both go through moveInventory,
// which moves only the difference between what a document held and what it
// holds now, so edits, cancellations and reopened jobs balance exactly.
// ---------------------------------------------------------------------------
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import StockTransaction from '../models/StockTransaction.js';
import ApiError from '../utils/ApiError.js';
import { round2 } from '../utils/jobCardMath.js';

const OBJECT_ID = /^[a-f\d]{24}$/i;

/**
 * Inventory parts on a list of lines: product id -> quantity. Only part lines
 * picked from the workshop's inventory (catalogId is a product id) count;
 * services, labour, package headers and typed-in items never touch stock.
 */
export function inventoryQuantities(lines: any[] | undefined): Map<string, number> {
  const needs = new Map<string, number>();
  for (const line of lines || []) {
    if (line?.type !== 'part' || line.isPackageHeader) continue;
    const id = String(line.catalogId || '');
    const qty = Number(line.qty) || 0;
    if (!OBJECT_ID.test(id) || !mongoose.isValidObjectId(id) || qty <= 0) continue;
    needs.set(id, round2((needs.get(id) || 0) + qty));
  }
  return needs;
}

/** What a document took out of stock, in the shape stored on the job card. */
export const issuedFromLines = (lines: any[] | undefined) =>
  [...inventoryQuantities(lines)].map(([productId, qty]) => ({ productId, qty }));

/** A stored stock record turned back into lines moveInventory understands. */
export const linesFromIssued = (issued: any[] | undefined) =>
  (issued || []).map((entry: any) => ({ type: 'part', catalogId: String(entry.productId), qty: entry.qty }));

/** Plain line objects from a Mongoose array (or plain array). */
export const plainLines = (lines: any): any[] =>
  Array.from(lines || []).map((line: any) => (line?.toObject ? line.toObject() : line));

export type StockSource = { kind: 'Bill' | 'Job Card'; id: any; number: string };

const WORDING: Record<StockSource['kind'], { noun: string; takeType: string }> = {
  Bill: { noun: 'this bill', takeType: 'Sale' },
  'Job Card': { noun: 'this job card', takeType: 'Issued' },
};

/**
 * Move inventory from what a document held (`before`) to what it holds now
 * (`after`), writing one stock transaction per product. Runs inside the
 * caller's transaction, so a shortage on any part undoes the whole change.
 */
export async function moveInventory(before: any[], after: any[], source: StockSource, actor: any, session: any, note: string) {
  const was = inventoryQuantities(before);
  const now = inventoryQuantities(after);
  const { noun, takeType } = WORDING[source.kind];
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const take = round2((now.get(id) || 0) - (was.get(id) || 0)); // > 0 takes stock out, < 0 puts it back
    if (!take) continue;
    const product: any = await Product.findOneAndUpdate(
      take > 0 ? { _id: id, 'inventory.quantity': { $gte: take } } : { _id: id },
      { $inc: { 'inventory.quantity': -take }, $set: { lastMovementDate: new Date() } },
      { new: true, session }
    );
    if (!product) {
      const existing: any = await Product.findById(id).session(session).select('productName inventory.quantity').lean();
      if (!existing) continue; // no longer in this workshop's inventory: nothing to move
      const inStock = existing.inventory?.quantity ?? 0;
      throw new ApiError(
        400,
        `Not enough stock for ${existing.productName}: ${inStock} in stock, ${noun} needs ${take}${was.get(id) ? ' more' : ''}. Add stock in Inventory first.`
      );
    }
    const stockAfter = product.inventory.quantity;
    await StockTransaction.create([{
      productId: product._id,
      transactionType: take > 0 ? takeType : 'Adjustment',
      quantity: -take,
      reference: { type: source.kind, id: source.id, number: source.number },
      stockBefore: round2(stockAfter + take),
      stockAfter,
      notes: note,
      recordedBy: actor?._id || null,
      unitCost: product.pricing?.costPrice,
    }], { session });
  }
}
