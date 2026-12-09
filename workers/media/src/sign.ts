// Short-lived read URLs: HMAC-SHA256 over "key\nexpiry", checked without a database call.
// Expiry is rounded up to a 15-minute boundary so the same photo gets the same URL for
// a while and the browser cache can be used.
const enc = new TextEncoder();
const WINDOW = 15 * 60;

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return null;
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '=');
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const keys = new Map<string, Promise<CryptoKey>>();
function hmacKey(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keys.set(secret, k);
  }
  return k;
}

/** Expiry (unix seconds) for a URL issued at `nowSec` that stays valid at least `ttlSec`. */
export const expiryFor = (nowSec: number, ttlSec: number) => Math.ceil((nowSec + ttlSec) / WINDOW) * WINDOW;

export async function sign(secret: string, key: string, exp: number): Promise<string> {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`${key}\n${exp}`)));
}

/** Constant-time check (crypto.subtle.verify) that `sig` was issued for this key and expiry, and has not expired. */
export async function verify(secret: string, key: string, exp: number, sig: string, nowSec: number): Promise<boolean> {
  if (!Number.isSafeInteger(exp) || exp < nowSec) return false;
  const raw = unb64url(sig);
  if (!raw) return false;
  return crypto.subtle.verify('HMAC', await hmacKey(secret), raw, enc.encode(`${key}\n${exp}`));
}
