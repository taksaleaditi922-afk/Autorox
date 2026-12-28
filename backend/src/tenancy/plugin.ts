// ---------------------------------------------------------------------------
// Mongoose plugin that makes a model workshop-owned.
//
//   schema.plugin(tenantScoped)
//
// adds an immutable, required `tenantId` and enforces it everywhere Mongoose
// lets us hook in:
//   - every query operation gets `{ tenantId }` ANDed into its filter
//     (populate, findById and exists go through these too);
//   - new documents, insertMany and bulkWrite inserts are stamped with it;
//   - aggregate pipelines get a leading `$match: { tenantId }`.
//
// With no workshop context the operation throws (fail closed). Only
// `runUnscoped()` (see ./context.ts) turns the filter off.
//
// Not covered: `Model.collection.*` raw driver calls, which skip Mongoose
// entirely. Do not use them on workshop-owned models outside migrations.
// ---------------------------------------------------------------------------

import mongoose, { Schema } from 'mongoose';
import { currentTenantId, isUnscoped } from './context.js';

export class TenantContextError extends Error {
  statusCode = 500;
  constructor(message: string) {
    super(message);
    this.name = 'TenantContextError';
  }
}

const FILTERED_QUERIES = [
  'countDocuments',
  'distinct',
  'find',
  'findOne',
  'findOneAndDelete',
  'findOneAndReplace',
  'findOneAndUpdate',
  'replaceOne',
  'updateMany',
  'updateOne',
  'deleteMany',
  'deleteOne',
] as const;

/** The workshop id to enforce, or null inside runUnscoped(). Throws with no context. */
function enforcedTenant(operation: string, model: string): mongoose.Types.ObjectId | null {
  if (isUnscoped()) return null;
  const id = currentTenantId();
  if (!id) {
    throw new TenantContextError(`${model}.${operation} ran without a workshop context`);
  }
  return new mongoose.Types.ObjectId(id);
}

/** The workshop a document belongs to (the field is added by this plugin, so models' types omit it). */
export function tenantIdOf(doc: any): string | null {
  const value = doc?.get ? doc.get('tenantId') : doc?.tenantId;
  return value ? String(value) : null;
}

function withTenant(filter: any, tenantId: mongoose.Types.ObjectId) {
  return { ...(filter || {}), tenantId };
}

export interface TenantScopedOptions {
  /** Add a plain `{ tenantId: 1 }` index. Turn off when the model declares its own unique one. */
  index?: boolean;
}

export default function tenantScoped(schema: Schema, options: TenantScopedOptions = {}) {
  schema.add({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, immutable: true, index: options.index !== false },
  });

  schema.pre(FILTERED_QUERIES as any, { document: false, query: true } as any, function (this: any, next: (err?: Error) => void) {
    try {
      const tenantId = enforcedTenant(this.op, this.model?.modelName || 'Model');
      if (tenantId) this.where({ tenantId });
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  // estimatedDocumentCount reads collection metadata and cannot be filtered.
  schema.pre('estimatedDocumentCount' as any, function (this: any, next: (err?: Error) => void) {
    if (isUnscoped()) return next();
    next(new TenantContextError(`${this.model?.modelName}.estimatedDocumentCount cannot be limited to a workshop; use countDocuments`));
  });

  const stampDocument = function (this: any, next: (err?: Error) => void) {
    try {
      const tenantId = enforcedTenant('save', (this.constructor as any)?.modelName || 'Model');
      if (!tenantId) return next();
      if (this.isNew) {
        // Overwrite whatever the request body carried (immutable allows this while new).
        this.set('tenantId', tenantId);
        return next();
      }
      if (!this.tenantId || String(this.tenantId) !== String(tenantId)) {
        return next(new TenantContextError('This record belongs to another workshop'));
      }
      next();
    } catch (err) {
      next(err as Error);
    }
  };
  schema.pre('validate', stampDocument);
  // validateBeforeSave: false skips the validate hook, so stamp again on save.
  schema.pre('save', stampDocument);

  schema.pre('insertMany', function (this: any, next: (err?: Error) => void, docs: any) {
    try {
      const tenantId = enforcedTenant('insertMany', this.modelName || 'Model');
      if (tenantId) {
        for (const doc of Array.isArray(docs) ? docs : [docs]) {
          if (doc && typeof doc === 'object') doc.tenantId = tenantId;
        }
      }
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  schema.pre('bulkWrite' as any, function (this: any, next: (err?: Error) => void, ops: any[]) {
    try {
      const tenantId = enforcedTenant('bulkWrite', this.modelName || 'Model');
      if (tenantId) {
        for (const op of ops || []) {
          if (op.insertOne) op.insertOne.document = { ...op.insertOne.document, tenantId };
          for (const kind of ['updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'replaceOne']) {
            if (op[kind]) op[kind].filter = withTenant(op[kind].filter, tenantId);
          }
          if (op.replaceOne) op.replaceOne.replacement = { ...op.replaceOne.replacement, tenantId };
        }
      }
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  schema.pre('aggregate', function (this: any, next: (err?: Error) => void) {
    try {
      const tenantId = enforcedTenant('aggregate', this._model?.modelName || 'Model');
      if (tenantId) this.pipeline().unshift({ $match: { tenantId } });
      next();
    } catch (err) {
      next(err as Error);
    }
  });
}
