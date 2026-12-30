// ---------------------------------------------------------------------------
// Encrypts small secrets kept in the database (e.g. a booking website's API
// key) with AES-256-GCM. The key is derived from INTEGRATION_SECRET, or from
// JWT_SECRET when that is not set. If the secret changes, stored values can no
// longer be read and have to be entered again.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
import env from '../config/env.js';

let cachedKey: Buffer | null = null;

function key() {
  if (!cachedKey) {
    const secret = process.env.INTEGRATION_SECRET || env.jwtSecret;
    cachedKey = Buffer.from(crypto.hkdfSync('sha256', secret, 'garagebabu-integrations', 'secret-box-v1', 32));
  }
  return cachedKey;
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join(':');
}

/** The plain text, or null when the value cannot be read (corrupt or a different secret). */
export function open(sealed: string): string | null {
  try {
    const [version, iv, tag, data] = String(sealed || '').split(':');
    if (version !== 'v1' || !iv || !tag || !data) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
