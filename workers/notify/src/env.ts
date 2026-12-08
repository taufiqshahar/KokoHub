// Worker configuration, checked once per invocation so a missing value fails loudly.
import type { Queue } from './platform.ts';
import type { DueSchool } from '../../../supabase/functions/_shared/digest.ts';

export interface Env {
  /** PostgREST root: https://<ref>.supabase.co/rest/v1, or a Neon Data API URL. */
  DB_REST_URL?: string;
  /** Service key for that API (secret). Bypasses RLS: only these RPCs are called. */
  DB_SERVICE_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
  /** Public app URL, for links in e-mails. */
  APP_URL?: string;
  DIGESTS: Queue<DueSchool>;
}

export interface Config {
  dbRestUrl: string;
  dbKey: string;
  resendKey: string;
  from: string;
  replyTo?: string;
  appUrl: string;
}

export function readConfig(env: Env): Config {
  const missing = (['DB_REST_URL', 'DB_SERVICE_KEY', 'RESEND_API_KEY', 'EMAIL_FROM', 'APP_URL'] as const)
    .filter((k) => !env[k]?.trim());
  if (missing.length) throw new Error(`Missing Worker settings: ${missing.join(', ')}`);
  for (const k of ['DB_REST_URL', 'APP_URL'] as const) {
    let u: URL;
    try {
      u = new URL(env[k]!);
    } catch {
      throw new Error(`${k} is not a URL`);
    }
    if (u.protocol !== 'https:') throw new Error(`${k} must use https`);
  }
  return {
    dbRestUrl: env.DB_REST_URL!.trim(), dbKey: env.DB_SERVICE_KEY!.trim(), resendKey: env.RESEND_API_KEY!.trim(),
    from: env.EMAIL_FROM!.trim(), replyTo: env.EMAIL_REPLY_TO?.trim() || undefined, appUrl: env.APP_URL!.trim(),
  };
}
