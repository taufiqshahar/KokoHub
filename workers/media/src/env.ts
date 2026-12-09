// Worker configuration, checked on each request so a missing value fails loudly.
import type { R2Bucket } from './platform.ts';

export interface Env {
  /** R2 bucket binding (wrangler.jsonc). */
  MEDIA: R2Bucket;
  /** PostgREST root: https://<ref>.supabase.co/rest/v1, or a Neon Data API URL. */
  DB_REST_URL?: string;
  /** The public anon key, sent as `apikey` (Supabase needs it; leave empty elsewhere). */
  DB_ANON_KEY?: string;
  /** Secret, at least 32 characters: signs the short-lived read URLs. */
  MEDIA_SIGNING_KEY?: string;
  /** Origins of the app allowed to call this Worker, comma-separated (https://...). */
  APP_ORIGINS?: string;
}

export interface Config {
  dbRestUrl: string;
  anonKey?: string;
  signingKey: string;
  origins: string[];
}

export function readConfig(env: Env): Config {
  const missing = (['DB_REST_URL', 'MEDIA_SIGNING_KEY', 'APP_ORIGINS'] as const).filter((k) => !env[k]?.trim());
  if (!env.MEDIA) missing.push('MEDIA (R2 binding)' as never);
  if (missing.length) throw new Error(`Missing Worker settings: ${missing.join(', ')}`);
  const https = (k: string, v: string) => {
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new Error(`${k} is not a URL: ${v}`);
    }
    if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error(`${k} must use https: ${v}`);
    return u;
  };
  https('DB_REST_URL', env.DB_REST_URL!.trim());
  const origins = env.APP_ORIGINS!.split(',').map((s) => s.trim()).filter(Boolean).map((o) => {
    const u = https('APP_ORIGINS', o);
    if (u.origin !== o.replace(/\/$/, '')) throw new Error(`APP_ORIGINS takes origins only (no path): ${o}`);
    return u.origin;
  });
  const signingKey = env.MEDIA_SIGNING_KEY!.trim();
  if (signingKey.length < 32) throw new Error('MEDIA_SIGNING_KEY must be at least 32 characters');
  return { dbRestUrl: env.DB_REST_URL!.trim().replace(/\/$/, ''), anonKey: env.DB_ANON_KEY?.trim() || undefined, signingKey, origins };
}
