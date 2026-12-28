// ---------------------------------------------------------------------------
// Browser storage keys scoped to the signed-in workshop and user.
//
// Several screens keep drafts in localStorage. On a shared computer two
// workshops (or two staff) may sign in one after the other, so every such key
// carries the workshop and user id: one account never sees another's drafts.
// ---------------------------------------------------------------------------

function currentAccount(): { tenantId?: string; id?: string } | null {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null');
  } catch {
    return null;
  }
}

/** `base` suffixed with the signed-in workshop and user, e.g. `drafts:6612…:6613…`. */
export function scopedKey(base: string): string {
  const account = currentAccount();
  if (account?.tenantId && account?.id) return `${base}:${account.tenantId}:${account.id}`;
  return `${base}:anonymous`;
}
