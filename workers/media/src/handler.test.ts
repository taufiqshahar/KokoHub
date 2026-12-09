import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccessCache } from './access.ts';
import { readConfig, type Config, type Env } from './env.ts';
import { handle, MAX_BYTES, type Deps } from './handler.ts';
import worker from './index.ts';
import { newKey, schoolOf, sniff } from './paths.ts';
import type { R2Bucket, R2Object, R2ObjectBody, R2PutOptions } from './platform.ts';
import { expiryFor } from './sign.ts';

const SCHOOL = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const USER = 'aaaaaaaa-2222-4333-8444-555555555555';
const ORIGIN = 'https://app.kokohub.test';
const BASE = 'https://media.kokohub.test';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

const cfg: Config = readConfig({
  DB_REST_URL: 'https://db.kokohub.test/rest/v1', DB_ANON_KEY: 'anon-key',
  MEDIA_SIGNING_KEY: 'x'.repeat(40), APP_ORIGINS: ORIGIN, MEDIA: {} as R2Bucket,
});

class MemBucket implements R2Bucket {
  objects = new Map<string, { bytes: Uint8Array<ArrayBuffer>; opts?: R2PutOptions }>();
  private meta(key: string): R2Object | null {
    const o = this.objects.get(key);
    return o ? { key, size: o.bytes.length, httpEtag: `"e-${o.bytes.length}"`, uploaded: new Date(), httpMetadata: o.opts?.httpMetadata, customMetadata: o.opts?.customMetadata } : null;
  }
  async head(key: string) { return this.meta(key); }
  async get(key: string): Promise<R2ObjectBody | null> {
    const m = this.meta(key);
    return m ? { ...m, body: new Response(this.objects.get(key)!.bytes).body! } : null;
  }
  async put(key: string, value: ArrayBuffer, opts?: R2PutOptions) {
    this.objects.set(key, { bytes: new Uint8Array(value), opts });
    return this.meta(key);
  }
}

type Member = { role: 'admin' | 'pk' | 'teacher'; subscription?: string } | null | 'bad-token';
let members: Record<string, Member>;
let rpcCalls: { url: string; init: RequestInit }[];
let now: number;
let bucket: MemBucket;
const deps = (): Deps => ({
  bucket,
  now: () => now,
  fetch: (async (url: string, init: RequestInit) => {
    rpcCalls.push({ url, init });
    const school = (JSON.parse(String(init.body)) as { p_school: string }).p_school;
    const m = members[school] ?? null;
    if (m === 'bad-token') return new Response('{"message":"JWT expired"}', { status: 401 });
    return Response.json(m && { user_id: USER, role: m.role, subscription: m.subscription ?? 'active' });
  }) as typeof fetch,
});

const req = (path: string, init: RequestInit & { token?: string | null } = {}) => {
  const headers = new Headers(init.headers);
  headers.set('Origin', ORIGIN);
  if (init.token !== null) headers.set('Authorization', `Bearer ${init.token ?? 'user.jwt.token'}`);
  return new Request(BASE + path, { ...init, headers });
};
const upload = (body: Uint8Array<ArrayBuffer>, q = `school=${SCHOOL}&kind=meetings`, type = 'image/jpeg', token?: string | null) =>
  handle(req(`/upload?${q}`, { method: 'POST', body, headers: { 'Content-Type': type }, token }), cfg, deps());
const signFor = (path: string, token?: string | null) =>
  handle(req('/sign', { method: 'POST', body: JSON.stringify({ path }), token }), cfg, deps());

beforeEach(() => {
  clearAccessCache();
  members = { [SCHOOL]: { role: 'teacher' } };
  rpcCalls = [];
  now = Date.UTC(2027, 2, 10, 4, 3, 0);
  bucket = new MemBucket();
});

describe('upload', () => {
  it('stores a member\'s photo under the school with its real type, and asks the database with the user\'s token', async () => {
    const res = await upload(JPEG);
    expect(res.status).toBe(201);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const { path } = (await res.json()) as { path: string };
    expect(path).toMatch(new RegExp(`^${SCHOOL}/meetings/2027/[0-9a-f-]{36}\\.jpg$`));
    expect(schoolOf(path)).toBe(SCHOOL);
    const stored = bucket.objects.get(path)!;
    expect([...stored.bytes]).toEqual([...JPEG]);
    expect(stored.opts).toEqual({ httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { uploadedBy: USER } });
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0]!.url).toBe('https://db.kokohub.test/rest/v1/rpc/media_access');
    const h = rpcCalls[0]!.init.headers as Record<string, string>;
    expect(h.Authorization).toBe('Bearer user.jwt.token');
    expect(h.apikey).toBe('anon-key');
    expect(JSON.parse(String(rpcCalls[0]!.init.body))).toEqual({ p_school: SCHOOL });
  });

  it('names the file by what the bytes are (PNG)', async () => {
    const { path } = (await (await upload(PNG, undefined, 'image/png')).json()) as { path: string };
    expect(path.endsWith('.png')).toBe(true);
  });

  it.each([
    ['no token', () => upload(JPEG, undefined, undefined, null), 401],
    ['an expired token', () => { members[SCHOOL] = 'bad-token'; return upload(JPEG); }, 401],
    ['another school', () => upload(JPEG, `school=${OTHER}&kind=meetings`), 403],
    ['a bad school id', () => upload(JPEG, 'school=../etc&kind=meetings'), 400],
    ['an unknown kind', () => upload(JPEG, `school=${SCHOOL}&kind=secrets`), 400],
    ['a teacher changing the logo', () => upload(JPEG, `school=${SCHOOL}&kind=logo`), 403],
    ['an expired subscription', () => { members[SCHOOL] = { role: 'admin', subscription: 'expired' }; return upload(JPEG); }, 402],
    ['a PNG sent as JPEG', () => upload(PNG, undefined, 'image/jpeg'), 415],
    ['an HTML file', () => upload(new TextEncoder().encode('<script>alert(1)</script>'), undefined, 'image/jpeg'), 415],
    ['an empty body', () => upload(new Uint8Array(), undefined, 'image/jpeg'), 400],
    ['a file over 5 MB', () => { const big = new Uint8Array(MAX_BYTES + 1); big.set(JPEG); return upload(big); }, 413],
  ])('refuses %s', async (_label, call, status) => {
    const res = await call();
    expect(res.status).toBe(status);
    expect(((await res.json()) as { error: string }).error).toBeTruthy();
    expect(bucket.objects.size).toBe(0);
  });

  it('lets staff change the logo', async () => {
    members[SCHOOL] = { role: 'pk' };
    expect((await upload(JPEG, `school=${SCHOOL}&kind=logo`)).status).toBe(201);
  });
});

describe('signed read URLs', () => {
  const stored = async () => ((await (await upload(JPEG)).json()) as { path: string }).path;
  const urlOf = async (path: string) => {
    const res = await signFor(path);
    expect(res.status).toBe(200);
    return ((await res.json()) as { url: string; expiresAt: string });
  };
  const get = (url: string, init: RequestInit = {}) => handle(new Request(url, init), cfg, deps());

  it('serves the photo through a signed URL, privately cached until it expires', async () => {
    const path = await stored();
    const { url, expiresAt } = await urlOf(path);
    expect(url.startsWith(`${BASE}/o/${path}?exp=`)).toBe(true);
    const exp = Date.parse(expiresAt) / 1000;
    expect(exp - now / 1000).toBeGreaterThanOrEqual(3600);
    const res = await get(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('Cache-Control')).toBe(`private, max-age=${exp - now / 1000}`);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...JPEG]);
  });

  it('gives the same URL within a 15-minute window, so the browser cache is used', async () => {
    const path = await stored();
    const a = (await urlOf(path)).url;
    now += 5 * 60_000;
    expect((await urlOf(path)).url).toBe(a);
    expect(expiryFor(1000, 3600) % 900).toBe(0);
  });

  it('answers 304 when the browser already has it, and HEAD without a body', async () => {
    const { url } = await urlOf(await stored());
    const etag = (await get(url)).headers.get('ETag')!;
    expect((await get(url, { headers: { 'If-None-Match': etag } })).status).toBe(304);
    const head = await get(url, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Length')).toBe(String(JPEG.length));
    expect(await head.text()).toBe('');
  });

  it('refuses a changed signature, another file with the same signature, and an expired URL', async () => {
    const path = await stored();
    const other = await stored();
    const { url } = await urlOf(path);
    const u = new URL(url);
    const sig = u.searchParams.get('sig')!;
    u.searchParams.set('sig', (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1));
    expect((await get(u.toString())).status).toBe(403);
    expect((await get(url.replace(path, other))).status).toBe(403);
    expect((await get(url.replace(/exp=\d+/, 'exp=9999999999'))).status).toBe(403);
    now += 2 * 3600_000;
    expect((await get(url)).status).toBe(403);
  });

  it('only signs for members of the photo\'s school, and checks the path', async () => {
    const theirs = newKey(OTHER, 'students', 'image/jpeg', new Date(now));
    expect((await signFor(theirs)).status).toBe(403);
    expect((await signFor(`${SCHOOL}/../../${OTHER}/x.jpg`)).status).toBe(400);
    expect((await signFor(await stored(), null)).status).toBe(401);
  });

  it('answers 404 for a signed URL to a file that is not there', async () => {
    const { url } = await urlOf(newKey(SCHOOL, 'meetings', 'image/jpeg', new Date(now)));
    expect((await get(url)).status).toBe(404);
  });

  it('asks the database once a minute per user and school, not on every photo', async () => {
    const path = await stored();
    await urlOf(path);
    await urlOf(path);
    expect(rpcCalls).toHaveLength(1);
    now += 61_000;
    await urlOf(path);
    expect(rpcCalls).toHaveLength(2);
  });
});

describe('browser access (CORS)', () => {
  it('allows only the app\'s origin', async () => {
    const pre = (origin: string) => handle(new Request(`${BASE}/upload`, { method: 'OPTIONS', headers: { Origin: origin } }), cfg, deps());
    const ok = await pre(ORIGIN);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(ok.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    expect((await pre('https://evil.test')).status).toBe(403);
  });
});

describe('paths', () => {
  it('recognises images by their bytes', () => {
    expect(sniff(JPEG)).toBe('image/jpeg');
    expect(sniff(PNG)).toBe('image/png');
    expect(sniff(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniff(new TextEncoder().encode('GIF89a'))).toBeNull();
  });
  it('accepts only keys this Worker issues', () => {
    const k = newKey(SCHOOL, 'programs', 'image/webp', new Date(Date.UTC(2026, 0, 1)), USER);
    expect(k).toBe(`${SCHOOL}/programs/2026/${USER}.webp`);
    for (const bad of [`${SCHOOL}/programs/2026/${USER}.svg`, `${SCHOOL}/other/2026/${USER}.jpg`,
      `../${SCHOOL}/programs/2026/${USER}.jpg`, `${USER.toUpperCase()}/programs/2026/${USER}.jpg`]) {
      expect(schoolOf(bad)).toBeNull();
    }
  });
});

describe('settings and failures', () => {
  const env = (o: Partial<Env>): Env => ({
    MEDIA: new MemBucket(), DB_REST_URL: 'https://db.test/rest/v1', MEDIA_SIGNING_KEY: 'k'.repeat(32), APP_ORIGINS: ORIGIN, ...o,
  });
  it('rejects missing or unsafe settings', () => {
    expect(() => readConfig(env({ DB_REST_URL: '', APP_ORIGINS: ' ' }))).toThrow('DB_REST_URL, APP_ORIGINS');
    expect(() => readConfig(env({ MEDIA_SIGNING_KEY: 'short' }))).toThrow('at least 32');
    expect(() => readConfig(env({ APP_ORIGINS: 'http://app.test' }))).toThrow('https');
    expect(() => readConfig(env({ APP_ORIGINS: `${ORIGIN}/app` }))).toThrow('origins only');
    expect(readConfig(env({ APP_ORIGINS: `${ORIGIN}, https://staging.test` })).origins).toEqual([ORIGIN, 'https://staging.test']);
  });

  it('answers 503 (and logs) when the database is down or a setting is missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('boom', { status: 500 }));
    try {
      const r = () => new Request(`${BASE}/sign`, { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ path: newKey(SCHOOL, 'logo', 'image/png', new Date()) }) });
      expect((await worker.fetch(r(), env({}))).status).toBe(503);
      expect((await worker.fetch(r(), env({ MEDIA_SIGNING_KEY: undefined }))).status).toBe(503);
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      log.mockRestore();
    }
  });
});
