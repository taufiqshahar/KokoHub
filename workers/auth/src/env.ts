// Worker configuration, checked on every request so a missing value fails loudly.
export interface Hyperdrive {
  readonly connectionString: string;
}

export interface Env {
  /** Cloudflare Hyperdrive in front of Postgres, connecting as the kokohub_auth role. */
  HYPERDRIVE?: Hyperdrive;
  /** Public URL of this Worker, e.g. https://auth.kokohub.my (no path). */
  AUTH_URL?: string;
  /** The app's URL, e.g. https://kokohub.my. */
  APP_URL?: string;
  /** Extra app origins allowed to call this Worker (comma separated), e.g. a staging site. */
  APP_ORIGINS?: string;
  /** Secret: at least 32 random characters. Signs cookies and encrypts the JWT private key. */
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  /** Secret. */
  GOOGLE_CLIENT_SECRET?: string;
  /** Secret. */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

export interface Config {
  authUrl: string;
  appUrl: string;
  appOrigins: string[];
  secret: string;
  google?: { clientId: string; clientSecret: string };
  email: { apiKey: string; from: string };
}

const origin = (name: string, value: string, allowHttp: boolean): string => {
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (u.protocol !== 'https:' && !(allowHttp && u.hostname === '127.0.0.1')) throw new Error(`${name} must use https`);
  return u.origin;
};

/** `allowHttp` is for tests on 127.0.0.1 only. */
export function readConfig(env: Env, allowHttp = false): Config {
  const missing = (['AUTH_URL', 'APP_URL', 'BETTER_AUTH_SECRET', 'RESEND_API_KEY', 'EMAIL_FROM'] as const).filter((k) => !env[k]?.trim());
  if (missing.length) throw new Error(`Missing Worker settings: ${missing.join(', ')}`);
  const secret = env.BETTER_AUTH_SECRET!.trim();
  if (secret.length < 32) throw new Error('BETTER_AUTH_SECRET must be at least 32 characters');
  const authUrl = origin('AUTH_URL', env.AUTH_URL!, allowHttp);
  const app = new URL(env.APP_URL!.trim());
  origin('APP_URL', app.href, allowHttp);
  const extra = (env.APP_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    .map((s) => origin('APP_ORIGINS', s, allowHttp));
  const id = env.GOOGLE_CLIENT_ID?.trim();
  const gs = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!!id !== !!gs) throw new Error('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither');
  return {
    authUrl,
    appUrl: `${app.origin}${app.pathname}`,
    appOrigins: [...new Set([app.origin, ...extra])],
    secret,
    google: id && gs ? { clientId: id, clientSecret: gs } : undefined,
    email: { apiKey: env.RESEND_API_KEY!.trim(), from: env.EMAIL_FROM!.trim() },
  };
}
