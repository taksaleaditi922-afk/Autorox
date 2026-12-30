// Small helpers the connectors share.
import ApiError from '../../utils/ApiError.js';
import { SyncError } from './http.js';
import { isValidTimeZone, missingRequired } from './mapping.js';

export const text = (value: unknown, max = 200) => (value == null ? '' : String(value).trim().slice(0, max));

/** "…a1b2" — enough to recognise a secret, never enough to use it. */
export const hintOf = (value: string) => (value ? `…${value.slice(-4)}` : '');

/** Secret text from the admin: trimmed, single line, sensible length. */
export function secretText(value: unknown, label: string, { min = 1, max = 500 } = {}) {
  const out = String(value ?? '').trim();
  if (out.length < min) throw new ApiError(400, `Enter the ${label}`);
  if (out.length > max || /[\r\n]/.test(out)) throw new ApiError(400, `The ${label} does not look right. Copy it again.`);
  return out;
}

export function timezoneOf(value: unknown) {
  if (value === undefined || value === null || value === '') return 'Asia/Kolkata';
  if (!isValidTimeZone(value)) throw new ApiError(400, 'Unknown time zone. Use a name like Asia/Kolkata.');
  return String(value);
}

/** The later of two ISO times ('' counts as earliest). */
export function laterIso(a: string, b: string) {
  if (!a) return b || '';
  if (!b) return a;
  return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

/** One second before an ISO time, so a booking changed in that same second is not missed. */
export function oneSecondBefore(iso: string) {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? iso : new Date(t - 1000).toISOString();
}

/** Check a mapped order and attach what is missing. */
export function withChecks(raw: unknown, order: any, needModified: boolean) {
  return { raw, order, missing: missingRequired(order, { needModified }) };
}

export function notAList(where: string) {
  return new SyncError(`Couldn't find the bookings list in the response${where ? ` at "${where}"` : ''}. Open Preview and check the records path.`, 'bad_response');
}

/** Copy of a URL with secret-looking query values hidden, for showing in Preview. */
export function displayUrl(url: URL) {
  const copy = new URL(url.toString());
  for (const key of [...copy.searchParams.keys()]) {
    if (/key|secret|token|pass|auth|sig/i.test(key)) copy.searchParams.set(key, '…');
  }
  return copy.toString();
}

/** Plain object of short text values (fixed query parameters). */
export function cleanQuery(input: unknown, reserved: string[] = []) {
  if (input === undefined || input === null || input === '') return {};
  if (typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, 'Fixed query parameters must be name → value pairs');
  const out: Record<string, string> = {};
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > 20) throw new ApiError(400, 'At most 20 fixed query parameters');
  for (const [key, value] of entries) {
    const name = key.trim();
    if (!name) continue;
    if (!/^[A-Za-z0-9_.\-[\]]{1,60}$/.test(name)) throw new ApiError(400, `Query parameter "${name.slice(0, 30)}" has characters that are not allowed`);
    if (reserved.includes(name)) throw new ApiError(400, `"${name}" is set by GarageBabu; remove it from the fixed parameters`);
    if (/key|secret|token|pass/i.test(name)) throw new ApiError(400, `Put "${name}" in the sign-in settings, not in the fixed parameters, so it is stored encrypted`);
    out[name] = text(value, 200);
  }
  return out;
}
