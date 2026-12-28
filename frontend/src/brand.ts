// Product branding for the SaaS shell. Set VITE_PRODUCT_NAME at build time.
export const PRODUCT_NAME: string = import.meta.env.VITE_PRODUCT_NAME || 'AutoGarage';
export const SUPPORT_EMAIL: string = import.meta.env.VITE_SUPPORT_EMAIL || '';

/** Up to two initials for a workshop or product name, e.g. "Sharma Auto Works" -> "SA". */
export function initials(name: string | undefined | null): string {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return PRODUCT_NAME.slice(0, 2).toUpperCase();
  return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
