// ---------------------------------------------------------------------------
// Outgoing requests to booking systems, with the safety rules every connector
// shares. Workshop admins type these URLs in, so:
//   - https only (plain http only inside tests), standard port, no user:pass in the URL;
//   - the host must resolve to public addresses (no loopback / private / link-local);
//   - redirects are refused, each request times out after 15 s, a page is at most 8 MB.
// ---------------------------------------------------------------------------
import dns from 'node:dns';
import net from 'node:net';
import ApiError from '../../utils/ApiError.js';

export const TIMEOUT_MS = 15000;
export const MAX_BODY = 8 * 1024 * 1024;

export class SyncError extends Error {
  constructor(message: string, public code: string, public status = 0) {
    super(message);
  }
}

export const allowInsecureForTests = () => process.env.NODE_ENV === 'test' && process.env.BOOKING_SYNC_ALLOW_INSECURE === 'true';

const PRIVATE = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(address, prefix, 'ipv6');

export function isPrivateAddress(address: string) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return PRIVATE.check(mapped[1], 'ipv4');
  return PRIVATE.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');
}

/** A safe https URL to a named public host, or a 400 for the admin to fix. */
export function parseHttpsUrl(raw: unknown, what = 'link'): URL {
  const text = String(raw || '').trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ApiError(400, `Enter the full ${what}, starting with https://`);
  }
  const insecureOk = allowInsecureForTests();
  if (url.protocol !== 'https:' && !(insecureOk && url.protocol === 'http:')) throw new ApiError(400, `The ${what} must start with https://`);
  if (url.username || url.password) throw new ApiError(400, `Do not put a user name or password in the ${what}; enter them in the sign-in fields.`);
  if (url.port && url.port !== '443' && !insecureOk) throw new ApiError(400, `The ${what} must use the standard https port.`);
  if (!insecureOk && (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) || /^localhost$/i.test(url.hostname))) {
    throw new ApiError(400, `Use a domain name in the ${what}, not an IP address.`);
  }
  if (text.length > 500) throw new ApiError(400, `The ${what} is too long.`);
  url.hash = '';
  return url;
}

async function assertPublicHost(url: URL) {
  if (allowInsecureForTests()) return;
  const addresses = await dns.promises.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length) throw new SyncError(`Could not find ${url.hostname}. Check the link.`, 'network');
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new SyncError('The link points to a private network address, which is not allowed.', 'blocked');
}

export interface JsonResponse { status: number; body: any; headers: Headers; url: URL }

/** GET a JSON document safely. Network trouble becomes a SyncError; HTTP status is left to the caller. */
export async function getJson(url: URL, headers: Record<string, string> = {}): Promise<JsonResponse> {
  if (url.protocol !== 'https:' && !(allowInsecureForTests() && url.protocol === 'http:')) throw new SyncError('Only https links are allowed.', 'blocked');
  await assertPublicHost(url);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'GarageBabu-BookingSync/1.0', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err: any) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new SyncError(
      timedOut ? 'Too slow: the booking system did not answer within 15 seconds. Ask for fewer bookings per page.' : `Could not reach the booking system (${err?.cause?.code || err?.message || 'network error'}).`,
      'network'
    );
  }
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_BODY) throw new SyncError('Too big: one page was over 8 MB. Ask for fewer bookings per page.', 'too_big', response.status);
  const text = await response.text();
  if (text.length > MAX_BODY) throw new SyncError('Too big: one page was over 8 MB. Ask for fewer bookings per page.', 'too_big', response.status);
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: response.status, body, headers: response.headers, url };
}

/** Turn common HTTP failures into messages an admin can act on. */
export function failForStatus(res: JsonResponse, system = 'booking system') {
  if (res.status >= 200 && res.status < 300) return;
  if (res.status === 401 || res.status === 403) throw new SyncError(`Check the login: the ${system} refused the key or password (${res.status}).`, 'auth', res.status);
  if (res.status === 404) throw new SyncError(`Nothing was found at this link on the ${system}. Check the link.`, 'not_found', 404);
  if (res.status === 429) throw new SyncError(`The ${system} is rate limiting us. It will be tried again later.`, 'rate_limited', 429);
  throw new SyncError(`The ${system} answered with an error (${res.status}).`, 'http', res.status);
}

/** Basic auth header value. */
export const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
