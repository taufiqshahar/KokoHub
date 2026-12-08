// Minimal PostgREST RPC client (fetch only — no supabase-js in the Edge Functions).
import { UpstreamError } from './handlers.ts';

export interface RpcAuth {
  apiKey: string;   // project anon/publishable key or service-role key
  bearer: string;   // a user's JWT, or the service-role key
}

export function rpc<T>(supabaseUrl: string, fn: string, args: unknown, auth: RpcAuth, fetchFn: typeof fetch = fetch): Promise<T> {
  return rpcAt<T>(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1`, fn, args, auth, fetchFn);
}

/** RPC against a PostgREST root URL, e.g. https://<ref>.supabase.co/rest/v1 or a Neon Data API URL. */
export async function rpcAt<T>(restUrl: string, fn: string, args: unknown, auth: RpcAuth, fetchFn: typeof fetch = fetch): Promise<T> {
  if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Error(`Invalid RPC name: ${fn}`);
  const res = await fetchFn(`${restUrl.replace(/\/+$/, '')}/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: auth.apiKey,
      Authorization: `Bearer ${auth.bearer}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let body: { message?: unknown } | null = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON (e.g. gateway HTML error page) — fall through with body = null
  }
  if (!res.ok) {
    const message = typeof body?.message === 'string' ? body.message : `RPC ${fn} gagal (${res.status})`;
    // PostgREST returns 4xx for errors raised by our functions (auth, not found, invalid).
    throw new UpstreamError(message, res.status);
  }
  return body as T;
}

export function requireEnv(get: (k: string) => string | undefined, key: string): string {
  const v = get(key);
  if (!v) throw new Error(`Missing environment variable ${key}`);
  return v;
}
