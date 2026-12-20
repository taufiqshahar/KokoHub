// Tests only: a Supabase-shaped access token (HS256, WebCrypto), signed with the test
// server's secret (KOKOHUB_JWT_SECRET from supabase/tests/api.sh) unless another is given.
import type { AuthUser } from './repo';

/** Settings the API test runner passes to vitest. */
export const testEnv = (name: string): string | undefined =>
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[name];

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = new TextEncoder();

export async function token(user: AuthUser | null, opts: { secret?: string; expiresIn?: number } = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims = user
    ? { sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + (opts.expiresIn ?? 3600) }
    : { role: 'anon', iat: now, exp: now + 3600 };
  const part = (o: unknown) => b64url(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(opts.secret ?? testEnv('KOKOHUB_JWT_SECRET') ?? ''),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${unsigned}.${b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(unsigned))))}`;
}
