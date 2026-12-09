// HTTP routes of kokohub-media (docs/MEDIA.md):
//   POST /upload?school=<id>&kind=<kind>   body: the image   → 201 {path}
//   POST /sign   {path}                                    → {url, expiresAt}
//   GET  /o/<path>?exp=<unix>&sig=<hmac>                   → the image
import { lookupAccess, type AccessResult } from './access.ts';
import type { Config } from './env.ts';
import { isKind, isUuid, newKey, schoolOf, sniff, TYPES } from './paths.ts';
import type { R2Bucket, R2Object } from './platform.ts';
import { expiryFor, sign, verify } from './sign.ts';

export const MAX_BYTES = 5 * 1024 * 1024; // same limit as the old Supabase bucket
export const URL_TTL_S = 3600;

export interface Deps {
  bucket: R2Bucket;
  fetch: typeof fetch;
  now: () => number; // ms
}

function cors(cfg: Config, req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  return origin && cfg.origins.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
}

function json(cfg: Config, req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(cfg, req) },
  });
}
const fail = (cfg: Config, req: Request, status: number, error: string) => json(cfg, req, status, { error });

function bearer(req: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/.exec(req.headers.get('Authorization') ?? '');
  return m ? m[1]! : null;
}

/** Turns a lookup result into an error response, or null when the caller is a member. */
function denied(cfg: Config, req: Request, a: AccessResult): Response | null {
  if (a === 'unauthenticated') return fail(cfg, req, 401, 'Sesi tamat. Sila log masuk semula.');
  if (a === 'not-member') return fail(cfg, req, 403, 'Anda bukan ahli sekolah ini.');
  return null;
}

async function upload(req: Request, url: URL, cfg: Config, deps: Deps): Promise<Response> {
  const token = bearer(req);
  if (!token) return fail(cfg, req, 401, 'Sila log masuk.');
  const school = url.searchParams.get('school') ?? '';
  const kind = url.searchParams.get('kind') ?? '';
  if (!isUuid(school) || !isKind(kind)) return fail(cfg, req, 400, 'Permintaan tidak sah.');
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BYTES) return fail(cfg, req, 413, 'Gambar terlalu besar (maksimum 5MB).');

  const access = await lookupAccess(cfg, token, school, deps.fetch, deps.now());
  const no = denied(cfg, req, access);
  if (no) return no;
  const a = access as Exclude<AccessResult, string>;
  if (kind === 'logo' && a.role === 'teacher') return fail(cfg, req, 403, 'Hanya admin atau PK boleh menukar logo.');
  if (a.subscription === 'expired') {
    return fail(cfg, req, 402, 'Langganan sekolah telah tamat. Sila perbaharui langganan untuk memuat naik gambar baharu.');
  }

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length === 0) return fail(cfg, req, 400, 'Fail kosong.');
  if (bytes.length > MAX_BYTES) return fail(cfg, req, 413, 'Gambar terlalu besar (maksimum 5MB).');
  const type = sniff(bytes);
  const claimed = (req.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!type || (claimed && claimed !== type)) return fail(cfg, req, 415, 'Hanya gambar JPG, PNG atau WebP diterima.');

  const key = newKey(school, kind, type, new Date(deps.now()));
  await deps.bucket.put(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, {
    httpMetadata: { contentType: type },
    customMetadata: { uploadedBy: a.userId },
  });
  return json(cfg, req, 201, { path: key });
}

async function signUrl(req: Request, url: URL, cfg: Config, deps: Deps): Promise<Response> {
  const token = bearer(req);
  if (!token) return fail(cfg, req, 401, 'Sila log masuk.');
  let path: unknown;
  try {
    path = ((await req.json()) as { path?: unknown }).path;
  } catch {
    return fail(cfg, req, 400, 'Permintaan tidak sah.');
  }
  const school = typeof path === 'string' ? schoolOf(path) : null;
  if (!school) return fail(cfg, req, 400, 'Laluan gambar tidak sah.');
  const no = denied(cfg, req, await lookupAccess(cfg, token, school, deps.fetch, deps.now()));
  if (no) return no;

  const exp = expiryFor(Math.floor(deps.now() / 1000), URL_TTL_S);
  const sig = await sign(cfg.signingKey, path as string, exp);
  return json(cfg, req, 200, {
    url: `${url.origin}/o/${path as string}?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  });
}

async function serve(req: Request, url: URL, cfg: Config, deps: Deps): Promise<Response> {
  const key = decodeURIComponent(url.pathname.slice('/o/'.length));
  const nowS = Math.floor(deps.now() / 1000);
  const exp = Number(url.searchParams.get('exp'));
  if (!schoolOf(key) || !(await verify(cfg.signingKey, key, exp, url.searchParams.get('sig') ?? '', nowS))) {
    return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers: Record<string, string> = {
    'Cache-Control': `private, max-age=${exp - nowS}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Referrer-Policy': 'no-referrer',
    ...cors(cfg, req),
  };
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const meta = (obj: R2Object) => {
    const ct = obj.httpMetadata?.contentType ?? '';
    return { ...headers, ETag: obj.httpEtag, 'Content-Type': ct in TYPES ? ct : 'application/octet-stream' };
  };
  const inm = req.headers.get('If-None-Match');
  if (req.method === 'HEAD' || inm) {
    const head = await deps.bucket.head(key);
    if (!head) return notFound();
    if (inm === head.httpEtag) return new Response(null, { status: 304, headers: meta(head) });
    if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { ...meta(head), 'Content-Length': String(head.size) } });
  }
  const obj = await deps.bucket.get(key);
  if (!obj) return notFound();
  return new Response(obj.body, { status: 200, headers: { ...meta(obj), 'Content-Length': String(obj.size) } });
}

export async function handle(req: Request, cfg: Config, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') {
    const origin = req.headers.get('Origin');
    if (!origin || !cfg.origins.includes(origin)) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        ...cors(cfg, req),
        'Access-Control-Allow-Methods': 'GET, HEAD, POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (req.method === 'POST' && url.pathname === '/upload') return upload(req, url, cfg, deps);
  if (req.method === 'POST' && url.pathname === '/sign') return signUrl(req, url, cfg, deps);
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/o/')) return serve(req, url, cfg, deps);
  return new Response('Not found', { status: 404 });
}
