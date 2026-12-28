// ---------------------------------------------------------------------------
// Request-scoped workshop (tenant) context.
//
// Every authenticated request runs inside `runWithTenant(user.tenantId, ...)`.
// The tenant plugin (./plugin.ts) reads the id from here and adds it to every
// query, insert and aggregate on a workshop-owned model, so a service never
// has to remember to filter by workshop itself.
//
// Code that legitimately spans workshops (login, public approval links, the
// platform console, migrations) opts out with `runUnscoped(...)`. Anything that
// touches a workshop-owned model with *neither* context throws instead of
// silently reading every workshop's data.
// ---------------------------------------------------------------------------

import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantStore {
  tenantId: string | null;
  /** True only inside runUnscoped(): queries see every workshop. */
  unscoped: boolean;
}

const storage = new AsyncLocalStorage<TenantStore>();

/**
 * Mongoose queries and aggregates are lazy: they execute when awaited, which
 * would be *after* storage.run() has returned and outside the context. Start
 * them here, inside it, so `runUnscoped(() => Model.findOne(...))` is safe.
 */
function startInside<T>(store: TenantStore, fn: () => T): T {
  return storage.run(store, () => {
    const result: any = fn();
    if (result && typeof result.exec === 'function' && typeof result.then === 'function') {
      return result.exec();
    }
    return result;
  });
}

/** Run `fn` with every workshop-owned query limited to `tenantId`. */
export function runWithTenant<T>(tenantId: unknown, fn: () => T): T {
  const id = tenantId == null ? '' : String(tenantId);
  if (!id) throw new Error('runWithTenant requires a workshop id');
  return startInside({ tenantId: id, unscoped: false }, fn);
}

/** Run `fn` with workshop filtering switched off. Keep these blocks small. */
export function runUnscoped<T>(fn: () => T): T {
  return startInside({ tenantId: null, unscoped: true }, fn);
}

export function currentTenantId(): string | null {
  return storage.getStore()?.tenantId || null;
}

export function isUnscoped(): boolean {
  return storage.getStore()?.unscoped === true;
}

export function currentStore(): TenantStore | undefined {
  return storage.getStore();
}

/** Re-enter a store captured earlier (used where a library loses the async context). */
export function runInStore<T>(store: TenantStore | undefined, fn: () => T): T {
  return store ? storage.run(store, fn) : fn();
}
