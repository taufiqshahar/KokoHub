// Better Auth for KokoHub: magic link and Google sign-in, sessions in Postgres, and a
// short-lived JWT the data API (PostgREST / Neon Data API) verifies with our JWKS.
//
// The JWT has the shape Supabase used, so RLS needs no change:
//   sub = user id (uuid)  → auth.uid()
//   email                 → auth.jwt() ->> 'email' (invites are matched by e-mail)
//   role = authenticated  → the Postgres role PostgREST switches to
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins/jwt';
import { magicLink } from 'better-auth/plugins/magic-link';
import type { Pool } from 'pg';
import type { Config } from './env.ts';

/** Signs the access token. ES256 is accepted by PostgREST, Neon and every JWT library. */
export const JWT_ALG = 'ES256';
/** Lifetime of the access token. The app fetches a new one before it expires. */
export const JWT_TTL = '15m';
export const AUDIENCE = 'authenticated';

export interface AuthDeps {
  /** A pg Pool that connects as the kokohub_auth role (search_path = auth). */
  pool: Pool;
  /** Sends the magic-link e-mail. `url` is the app page that confirms the sign-in. */
  sendMagicLink(to: string, url: string): Promise<void>;
}

// Better Auth names columns in camelCase; ours are snake_case like the rest of the schema.
// The drift test (auth.api.test.ts) fails if a field is missing here.
const snake = <K extends string>(...keys: K[]) =>
  Object.fromEntries(keys.map((k) => [k, k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)])) as Record<K, string>;

export function createAuth(cfg: Config, deps: AuthDeps) {
  return betterAuth({
    appName: 'KokoHub',
    baseURL: cfg.authUrl,
    basePath: '/api/auth',
    secret: cfg.secret,
    database: deps.pool,
    trustedOrigins: cfg.appOrigins,
    telemetry: { enabled: false },

    user: { modelName: 'users', fields: snake('emailVerified', 'createdAt', 'updatedAt') },
    session: {
      modelName: 'sessions',
      fields: snake('expiresAt', 'createdAt', 'updatedAt', 'ipAddress', 'userAgent', 'userId'),
      expiresIn: 60 * 60 * 24 * 30,      // 30 days: teachers sign in on a shared school PC rarely
      updateAge: 60 * 60 * 24,           // extended at most once a day
    },
    account: {
      modelName: 'accounts',
      fields: snake('accountId', 'providerId', 'userId', 'accessToken', 'refreshToken', 'idToken',
        'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'createdAt', 'updatedAt'),
      // A teacher who first used a magic link can later use Google with the same address.
      accountLinking: { enabled: true, trustedProviders: ['google'] },
      // We only need Google to tell us who the user is, never to call Google for them.
      storeAccountCookie: false,
    },
    verification: { modelName: 'verifications', fields: snake('expiresAt', 'createdAt', 'updatedAt') },
    // Passwords are off: no password database to leak, no reset flow to abuse.
    emailAndPassword: { enabled: false },
    socialProviders: cfg.google
      ? { google: { clientId: cfg.google.clientId, clientSecret: cfg.google.clientSecret, prompt: 'select_account' } }
      : {},

    rateLimit: {
      enabled: true,
      storage: 'database',               // Worker isolates share nothing in memory
      modelName: 'rate_limits',
      fields: snake('lastRequest'),
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/magic-link': { window: 60 * 10, max: 5 },
        '/sign-in/social': { window: 60, max: 10 },
      },
    },
    advanced: {
      // Better Auth turns these off when NODE_ENV=test. Pin them on, everywhere, so the
      // tests exercise exactly what runs in production.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      database: { generateId: 'uuid' },  // auth.uid() is a uuid
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },  // set by Cloudflare, not the client
      useSecureCookies: cfg.authUrl.startsWith('https://'),
      cookiePrefix: 'kokohub',
      defaultCookieAttributes: { sameSite: 'lax', httpOnly: true },
    },

    plugins: [
      magicLink({
        expiresIn: 60 * 15,
        storeToken: 'hashed',            // a database leak does not leak live sign-in links
        async sendMagicLink({ email, url }) {
          // The e-mail links to the app, which asks for one click before using the token:
          // mail scanners (Outlook Safe Links, antivirus) open links, and a token is single-use.
          await deps.sendMagicLink(email, confirmPage(cfg, url));
        },
      }),
      jwt({
        jwks: { keyPairConfig: { alg: JWT_ALG }, jwksPath: '/jwks' },
        schema: { jwks: { fields: snake('publicKey', 'privateKey', 'createdAt', 'expiresAt') } },
        jwt: {
          issuer: cfg.authUrl,
          audience: AUDIENCE,
          expirationTime: JWT_TTL,
          definePayload: ({ user }) => ({ email: user.email, role: 'authenticated' }),
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * The app page that confirms a magic link: `<app>/#/masuk?pautan=<verify url>`.
 * The verify URL must be on this auth server; the app checks that again before following it.
 */
export function confirmPage(cfg: Config, verifyUrl: string): string {
  const u = new URL(verifyUrl);
  if (u.origin !== new URL(cfg.authUrl).origin) throw new Error('magic link is not on the auth server');
  const callback = u.searchParams.get('callbackURL');
  const app = callback && cfg.appOrigins.includes(new URL(callback, cfg.appUrl).origin) ? new URL(callback, cfg.appUrl) : new URL(cfg.appUrl);
  return `${app.origin}${app.pathname}#/masuk?pautan=${encodeURIComponent(u.toString())}`;
}
