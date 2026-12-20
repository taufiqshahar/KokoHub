// HTTP layer around Better Auth: only /api/auth/*, and CORS for the app's own origins.
// Cookies are HttpOnly and SameSite=Lax, so the app must be on the same site as this
// Worker (e.g. kokohub.my and auth.kokohub.my, or one origin with a route): see docs/AUTH.md.
import type { Auth } from './auth.ts';
import type { Config } from './env.ts';

const PREFIX = '/api/auth/';

const json = (status: number, body: unknown, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}

export async function handle(req: Request, cfg: Config, auth: () => Auth): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(PREFIX)) return json(404, { error: 'Tidak dijumpai.' });

  const origin = req.headers.get('Origin');
  const allowed = origin !== null && cfg.appOrigins.includes(origin);

  if (req.method === 'OPTIONS') {
    if (!allowed) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(origin),
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
      },
    });
  }

  const res = await auth().handler(req);
  // Copy: a Response from a handler may have immutable headers.
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  if (allowed) for (const [k, v] of Object.entries(corsHeaders(origin))) out.headers.set(k, v);
  return out;
}
