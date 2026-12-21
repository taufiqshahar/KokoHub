// The auth Worker end to end, against the throw-away Postgres and PostgREST of
// supabase/tests/api.sh (`npm run test:api`; skipped by plain `npm test`):
//   magic link e-mail → confirm → session cookie → JWT → PostgREST accepts it → RLS
// plus the security properties that matter: redirects, CORS, rate limits, one-time
// links, sign-out, forged tokens, and a schema that matches what Better Auth expects.
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthProvider } from '../../../src/data/auth';
import { PostgrestRepo } from '../../../src/data/postgrestRepo';
import { testEnv, token as hsToken } from '../../../src/data/testToken';
import { AUDIENCE, createAuth, type Auth } from './auth.ts';
import { readConfig } from './env.ts';
import { handle } from './handler.ts';

const API = testEnv('KOKOHUB_API_URL');
const DB = testEnv('KOKOHUB_AUTH_DB');
const JWKS_FILE = testEnv('KOKOHUB_JWKS_FILE');
const PSQL = (testEnv('KOKOHUB_PSQL') ?? '').split(' ').filter(Boolean);
const SCRIPTS = new URL('../../../scripts/auth/', import.meta.url).pathname;

/** psql as the superuser, failing on the first error; returns stdout. */
const psql = (db: string, args: string[], cwd?: string) =>
  execFileSync('psql', [...PSQL, '-d', db, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd });

const AUTH_URL = 'http://127.0.0.1:8787';
const APP = 'http://127.0.0.1:5173';
const cfg = readConfig({
  AUTH_URL, APP_URL: `${APP}/`, BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-secret',
  RESEND_API_KEY: 'unused', EMAIL_FROM: 'KokoHub <log-masuk@kokohub.test>',
}, true);

interface Mail { to: string; url: string }

/** A browser: one cookie jar, one IP address, requests from the app's origin. */
class Browser {
  jar = new Map<string, string>();
  constructor(private call: (r: Request) => Promise<Response>, readonly ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {}
  async req(path: string, init: { method?: string; body?: unknown; origin?: string | null; url?: string } = {}) {
    const headers = new Headers({ 'cf-connecting-ip': this.ip });
    if (init.origin !== null) headers.set('Origin', init.origin ?? APP);
    if (init.body !== undefined) headers.set('Content-Type', 'application/json');
    if (this.jar.size) headers.set('Cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await this.call(new Request(init.url ?? `${AUTH_URL}/api/auth${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body), redirect: 'manual',
    }));
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (value === '' || /max-age=0/i.test(c)) this.jar.delete(name); else this.jar.set(name, value);
    }
    return res;
  }
}

const b64urlDecode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const claims = (jwt: string) => JSON.parse(new TextDecoder().decode(b64urlDecode(jwt.split('.')[1]!))) as Record<string, unknown>;

async function verifyEs256(jwt: string, jwks: { keys: JsonWebKey[] & { kid?: string }[] }): Promise<boolean> {
  const [h, p, s] = jwt.split('.') as [string, string, string];
  const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as { alg: string; kid: string };
  const jwk = jwks.keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk || header.alg !== 'ES256') return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64urlDecode(s), new TextEncoder().encode(`${h}.${p}`));
}

describe.skipIf(!API || !DB || !JWKS_FILE || !PSQL.length)('kokohub-auth (Better Auth) end to end', () => {
  const pool = new pg.Pool({ connectionString: DB, max: 4 });
  const mails: Mail[] = [];
  let auth: Auth;
  const call = (r: Request) => handle(r, cfg, () => auth);
  const lastMail = (to: string) => [...mails].reverse().find((m) => m.to.toLowerCase() === to.toLowerCase());

  /** The verify URL inside the e-mail, after the app's confirmation page checks it. */
  const verifyUrlOf = (mail: Mail) => {
    const page = new URL(mail.url);
    expect(`${page.origin}${page.pathname}`).toBe(`${APP}/`);
    const link = new URL(decodeURIComponent(page.hash.replace('#/masuk?pautan=', '')));
    expect(link.origin).toBe(AUTH_URL);
    return link;
  };

  async function signIn(email: string, b = new Browser(call)) {
    const res = await b.req('/sign-in/magic-link', { body: { email, callbackURL: `${APP}/` } });
    expect(res.status).toBe(200);
    const link = verifyUrlOf(lastMail(email)!);
    const back = await b.req('', { url: link.toString(), origin: null }); // a top-level navigation
    expect(back.status).toBe(302);
    expect(back.headers.get('Location')).toBe(`${APP}/`);
    return b;
  }

  const tokenOf = async (b: Browser) => {
    const res = await b.req('/token');
    return res.status === 200 ? ((await res.json()) as { token: string }).token : null;
  };

  const repoFor = (b: Browser) => {
    const provider: AuthProvider = {
      currentUser: async () => {
        const res = await b.req('/get-session');
        const s = (await res.json()) as { user: { id: string; email: string } } | null;
        return s ? { id: s.user.id, email: s.user.email } : null;
      },
      accessToken: () => tokenOf(b), onAuthChange: () => () => {},
      signInWithEmail: async () => {}, signInWithGoogle: async () => {}, signOut: async () => {},
    };
    return new PostgrestRepo({ restUrl: API!, functionsUrl: 'http://127.0.0.1:9/unused', auth: provider, media: { upload: () => Promise.reject(new Error('unused')), url: async (p) => p } });
  };

  beforeAll(async () => {
    auth = createAuth(cfg, { pool, sendMagicLink: async (to, url) => { mails.push({ to, url }); } });
  });
  afterAll(() => pool.end());

  it('the identity schema is exactly what Better Auth expects (no drift after upgrades)', async () => {
    const m = await getMigrations(auth.options);
    expect(m.toBeCreated.map((t) => t.table)).toEqual([]);
    expect(m.toBeAdded.map((t) => t.table)).toEqual([]);
  });

  it('the auth role can reach identity tables only, never school data', async () => {
    await expect(pool.query('select count(*) from auth.users')).resolves.toBeTruthy();
    await expect(pool.query('select 1 from public.students limit 1')).rejects.toThrow(/permission denied/);
    await expect(pool.query('select 1 from public.schools limit 1')).rejects.toThrow(/permission denied/);
  });

  it('magic link → session → ES256 JWT shaped like Supabase\'s, verifiable with the JWKS', async () => {
    const email = `Cikgu.Ali.${Date.now()}@Sekolah.EDU.my`;
    const b = await signIn(email);
    expect(lastMail(email)).toBeDefined();

    const session = await b.req('/get-session');
    const body = (await session.json()) as { user: { id: string; email: string } };
    expect(body.user.email).toBe(email.toLowerCase());
    expect(body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(session.headers.get('Access-Control-Allow-Origin')).toBe(APP);

    const jwt = (await tokenOf(b))!;
    const c = claims(jwt);
    expect(c).toMatchObject({ sub: body.user.id, email: email.toLowerCase(), role: 'authenticated', aud: AUDIENCE, iss: AUTH_URL });
    expect((c.exp as number) - (c.iat as number)).toBe(15 * 60);
    const jwks = (await (await b.req('/jwks')).json()) as { keys: JsonWebKey[] };
    expect(await verifyEs256(jwt, jwks as never)).toBe(true);
  });

  it('PostgREST accepts the JWT once given the JWKS; RLS and e-mail invites work unchanged', async () => {
    const admin = await signIn(`admin.${Date.now()}@sekolah.test`);
    const jwt = (await tokenOf(admin))!;
    const before = await fetch(`${API}/schools?select=id`, { headers: { Authorization: `Bearer ${jwt}` } });
    expect(before.status).toBe(401);                       // key not trusted yet

    // Add the Worker's public key to PostgREST's keys and reload, as in production rotation.
    const jwks = (await (await admin.req('/jwks')).json()) as { keys: unknown[] };
    const current = JSON.parse(await readFile(JWKS_FILE!, 'utf8')) as { keys: unknown[] };
    await writeFile(JWKS_FILE!, JSON.stringify({ keys: [...current.keys, ...jwks.keys] }));
    await pool.query(`notify pgrst, 'reload config'`);
    let status = 0;
    for (let i = 0; i < 50 && status !== 200; i++) {
      status = (await fetch(`${API}/schools?select=id`, { headers: { Authorization: `Bearer ${jwt}` } })).status;
      if (status !== 200) await new Promise((r) => setTimeout(r, 100));
    }
    expect(status).toBe(200);

    const repo = repoFor(admin);
    const school = await repo.createSchool({ name: 'SK Better Auth', level: 'rendah', year: 2027, adminName: 'Cikgu Admin' });
    expect((await repo.mySchools()).map((m) => [m.school.id, m.role])).toEqual([[school, 'admin']]);

    const guruEmail = `guru.${Date.now()}@sekolah.test`;
    const teacherId = await repo.saveTeacher(school, { name: 'CIKGU GURU', email: guruEmail, active: true });
    const guru = await signIn(guruEmail);
    expect((await repoFor(guru).mySchools())).toEqual([expect.objectContaining({ role: 'teacher', teacherId })]);

    const stranger = await signIn(`orang.${Date.now()}@luar.test`);
    expect(await repoFor(stranger).mySchools()).toEqual([]);
  });

  it('users moved from Supabase keep their id, so they keep their school (export → import → sign in)', async () => {
    const tag = Date.now();
    const google = { id: crypto.randomUUID(), email: `Cikgu.Google.${tag}@MOE-DL.edu.my`, sub: `1098${tag}` };
    const plain = { id: crypto.randomUUID(), email: `cikgu.emel.${tag}@sekolah.test` };
    // A school created while sign-in was still Supabase's (a Supabase-shaped HS256 token).
    const before = new PostgrestRepo({ restUrl: API!, functionsUrl: 'http://127.0.0.1:9/unused',
      auth: { currentUser: async () => ({ id: google.id, email: google.email.toLowerCase() }), accessToken: () => hsToken({ id: google.id, email: google.email.toLowerCase() }),
        onAuthChange: () => () => {}, signInWithEmail: async () => {}, signInWithGoogle: async () => {}, signOut: async () => {} },
      media: { upload: () => Promise.reject(new Error('unused')), url: async (x) => x } });
    const school = await before.createSchool({ name: 'SK Pindah Supabase', level: 'rendah', year: 2027, adminName: 'Cikgu Google' });

    // A database shaped like Supabase's auth schema, with the cases the export must handle.
    const sb = `sb_${tag}`;
    psql('postgres', ['-c', `create database ${sb}`]);
    psql(sb, ['-c', `
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz, is_anonymous boolean default false);
      create table auth.identities (provider_id text, user_id uuid, provider text, identity_data jsonb, created_at timestamptz, updated_at timestamptz);
      insert into auth.users values
        ('${google.id}', '${google.email}', now(), '{"full_name":"Cikgu Google","avatar_url":"https://lh3.example/a.png"}', now() - interval '300 days', null, null, false),
        ('${plain.id}', '${plain.email}', null, '{}', now() - interval '100 days', now(), null, false),
        (gen_random_uuid(), 'dipadam.${tag}@sekolah.test', now(), '{}', now(), now(), now(), false),
        (gen_random_uuid(), null, null, '{}', now(), now(), null, true);
      insert into auth.identities values
        ('${google.sub}', '${google.id}', 'google', '{}', now(), now()),
        ('${google.email}', '${google.id}', 'email', '{}', now(), now());`]);
    const dir = await mkdtemp(join(tmpdir(), 'kokohub-users-'));
    try {
      expect(psql(sb, ['-A', '-t', '-f', `${SCRIPTS}export-supabase-users.sql`], dir).trim()).toBe('2|1');
      expect(psql('postgres', ['-A', '-t', '-f', `${SCRIPTS}import-users.sql`], dir).trim()).toBe('2|2|1|1');
      // Running it again changes nothing and does not fail.
      expect(psql('postgres', ['-A', '-t', '-f', `${SCRIPTS}import-users.sql`], dir).trim()).toBe('2|2|1|1');
    } finally {
      await rm(dir, { recursive: true, force: true });
      psql('postgres', ['-c', `drop database ${sb}`]);
    }

    const { rows } = await pool.query<{ id: string; email: string; name: string; email_verified: boolean; image: string | null }>(
      'select id, email, name, email_verified, image from auth.users where id = any($1) order by name', [[google.id, plain.id]]);
    expect(rows).toEqual([
      { id: google.id, email: google.email.toLowerCase(), name: 'Cikgu Google', email_verified: true, image: 'https://lh3.example/a.png' },
      { id: plain.id, email: plain.email, name: `cikgu.emel.${tag}`, email_verified: false, image: null },
    ]);
    const acc = await pool.query('select account_id from auth.accounts where user_id = $1 and provider_id = $2', [google.id, 'google']);
    expect(acc.rows).toEqual([{ account_id: google.sub }]);

    // First sign-in on the new system: same user, same school.
    const b = await signIn(google.email.toUpperCase());
    const me = (await (await b.req('/get-session')).json()) as { user: { id: string } };
    expect(me.user.id).toBe(google.id);
    expect((await repoFor(b).mySchools()).map((m) => [m.school.id, m.role])).toEqual([[school, 'admin']]);
    const b2 = await signIn(plain.email);
    expect(((await (await b2.req('/get-session')).json()) as { user: { id: string } }).user.id).toBe(plain.id);
  });

  it('the import stops, importing nothing, if an e-mail already belongs to someone else', async () => {
    const tag = Date.now();
    const email = `awal.${tag}@sekolah.test`;
    await signIn(email);                                   // signed up on the new system first
    const dir = await mkdtemp(join(tmpdir(), 'kokohub-users-'));
    try {
      const other = crypto.randomUUID();
      const fresh = crypto.randomUUID();
      await writeFile(join(dir, 'users.csv'), `id,email,email_verified,name,image,created_at,updated_at
${fresh},baru.${tag}@sekolah.test,t,Baru,,2026-01-01,2026-01-01
${other},${email.toUpperCase()},t,Awal,,2026-01-01,2026-01-01
`);
      await writeFile(join(dir, 'google.csv'), 'user_id,account_id,created_at,updated_at\n');
      expect(() => psql('postgres', ['-f', `${SCRIPTS}import-users.sql`], dir)).toThrow(/already belong to another user id/);
      const n = await pool.query('select count(*)::int n from auth.users where id = any($1)', [[other, fresh]]);
      expect(n.rows[0]).toEqual({ n: 0 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('a JWT signed by any other key is rejected by PostgREST', async () => {
    const b = await signIn(`palsu.${Date.now()}@sekolah.test`);
    const real = (await tokenOf(b))!;
    const [h, p] = real.split('.') as [string, string];
    const other = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, other.privateKey, new TextEncoder().encode(`${h}.${p}`)));
    const forged = `${h}.${p}.${btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
    expect((await fetch(`${API}/schools?select=id`, { headers: { Authorization: `Bearer ${forged}` } })).status).toBe(401);
  });

  it('a sign-in link works once; a second use gets no session', async () => {
    const email = `sekali.${Date.now()}@sekolah.test`;
    await signIn(email);
    const replay = new Browser(call);
    const res = await replay.req('', { url: verifyUrlOf(lastMail(email)!).toString(), origin: null });
    expect(res.headers.get('Location') ?? '').toMatch(/error=/);
    expect(await tokenOf(replay)).toBeNull();
  });

  it('signing out ends the session: no more tokens', async () => {
    const b = await signIn(`keluar.${Date.now()}@sekolah.test`);
    expect(await tokenOf(b)).not.toBeNull();
    expect((await b.req('/sign-out', { body: {} })).status).toBe(200);
    expect(await tokenOf(b)).toBeNull();
  });

  it('never redirects to another site (no open redirect via callbackURL)', async () => {
    const before = mails.length;
    const res = await new Browser(call).req('/sign-in/magic-link', { body: { email: 'mangsa@sekolah.test', callbackURL: 'https://evil.example/' } });
    expect(res.status).toBe(403);
    expect(mails.length).toBe(before);
  });

  it('CORS: only the app origin gets credentials; other sites cannot even preflight', async () => {
    const ok = await call(new Request(`${AUTH_URL}/api/auth/get-session`, { method: 'OPTIONS', headers: { Origin: APP } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(APP);
    expect(ok.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    const bad = await call(new Request(`${AUTH_URL}/api/auth/get-session`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }));
    expect(bad.status).toBe(403);
    const b = await signIn(`cors.${Date.now()}@sekolah.test`);
    const res = await b.req('/get-session', { origin: 'https://evil.example' });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('a cross-site POST carrying the session cookie is refused (CSRF)', async () => {
    const b = await signIn(`csrf.${Date.now()}@sekolah.test`);
    const res = await b.req('/sign-out', { body: {}, origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(await tokenOf(b)).not.toBeNull();
  });

  it('rate limit: at most 5 sign-in e-mails per address of origin per 10 minutes', async () => {
    const b = new Browser(call);
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await b.req('/sign-in/magic-link', { body: { email: `banjir.${i}@sekolah.test`, callbackURL: `${APP}/` } })).status);
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429, 429]);
  });

  it('Google sign-in starts with state and PKCE, returning to this Worker', async () => {
    const res = await new Browser(call).req('/sign-in/social', { body: { provider: 'google', callbackURL: `${APP}/`, disableRedirect: true } });
    expect(res.status).toBe(200);
    const u = new URL(((await res.json()) as { url: string }).url);
    expect(u.origin).toBe('https://accounts.google.com');
    expect(u.searchParams.get('redirect_uri')).toBe(`${AUTH_URL}/api/auth/callback/google`);
    expect(u.searchParams.get('state')).toBeTruthy();
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('only /api/auth/* is served', async () => {
    expect((await call(new Request(`${AUTH_URL}/`))).status).toBe(404);
    expect((await call(new Request(`${AUTH_URL}/rest/v1/students`))).status).toBe(404);
  });

  it('sign-in links are stored hashed, and the daily purge removes what has expired', async () => {
    const email = `hash.${Date.now()}@sekolah.test`;
    await new Browser(call).req('/sign-in/magic-link', { body: { email, callbackURL: `${APP}/` } });
    const token = verifyUrlOf(lastMail(email)!).searchParams.get('token')!;
    const { rows } = await pool.query<{ n: string }>('select count(*) n from auth.verifications where identifier = $1 or value like $2', [token, `%${token}%`]);
    expect(rows[0]!.n).toBe('0');

    const u = await pool.query<{ id: string }>(`insert into auth.users (name, email, email_verified) values ('x', $1, true) returning id`, [`lama.${Date.now()}@sekolah.test`]);
    await pool.query(`insert into auth.sessions (user_id, token, expires_at, updated_at) values ($1, $2, now() - interval '3 days', now())`, [u.rows[0]!.id, crypto.randomUUID()]);
    const purged = await pool.query<{ r: { sessions: number } }>('select auth.purge_expired() r');
    expect(purged.rows[0]!.r.sessions).toBeGreaterThanOrEqual(1);
  });
});
