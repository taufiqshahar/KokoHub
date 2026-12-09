// What the caller may do in a school, decided by the database: the user's own token
// is forwarded to the media_access RPC, so PostgREST checks it and RLS rules apply.
// Answers are kept for 60 s per (token, school): a removed member keeps access to
// photos for at most that long.
import type { Config } from './env.ts';

export type Role = 'admin' | 'pk' | 'teacher';
export interface Access { userId: string; role: Role; subscription: string }
export type AccessResult = Access | 'not-member' | 'unauthenticated';

const TTL_MS = 60_000;
const MAX_ENTRIES = 2_000;
const cache = new Map<string, { value: Access | 'not-member'; until: number }>();

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

type Raw = { user_id: string; role: Role; subscription: string };
function isRaw(v: unknown): v is Raw {
  const o = v as Record<string, unknown> | null;
  return !!o && typeof o.user_id === 'string' && (o.role === 'admin' || o.role === 'pk' || o.role === 'teacher')
    && typeof o.subscription === 'string';
}

export async function lookupAccess(
  cfg: Config, token: string, school: string, fetchFn: typeof fetch, nowMs: number,
): Promise<AccessResult> {
  const ck = `${await sha256(token)}:${school}`;
  const hit = cache.get(ck);
  if (hit && hit.until > nowMs) return hit.value;

  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (cfg.anonKey) headers.apikey = cfg.anonKey;
  const res = await fetchFn(`${cfg.dbRestUrl}/rpc/media_access`, {
    method: 'POST', headers, body: JSON.stringify({ p_school: school }),
  });
  if (res.status === 401 || res.status === 403) return 'unauthenticated';
  if (!res.ok) throw new Error(`media_access: HTTP ${res.status}`);
  const body = (await res.json()) as unknown;
  let value: Access | 'not-member';
  if (body === null) value = 'not-member';
  else if (isRaw(body)) value = { userId: body.user_id, role: body.role, subscription: body.subscription };
  else throw new Error('media_access: unexpected answer');

  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(ck, { value, until: nowMs + TTL_MS });
  return value;
}

/** Tests only. */
export const clearAccessCache = () => cache.clear();
