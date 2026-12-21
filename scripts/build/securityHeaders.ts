// Security headers for the built app, derived from the same VITE_* settings the app is
// built with, so the Content-Security-Policy allows exactly the servers this build
// talks to and nothing else. Used twice (vite.config.ts):
//   - written to dist/_headers, which Cloudflare (Workers static assets) applies;
//   - sent by `vite preview`, so the E2E suite runs under the production policy.
// A setting that is not a plain https origin (http only on localhost) stops the build:
// a typo here would otherwise ship a policy that silently blocks sign-in or photos.

export type BuildEnv = Record<string, string | undefined>;

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Origin of a configured URL, or undefined when the setting is empty. */
export function originOf(name: string, value: string | undefined): string | undefined {
  const v = (value ?? '').trim();
  if (!v) return undefined;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error(`${name} is not a URL: ${v}`);
  }
  const ok = u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL.has(u.hostname));
  if (!ok || u.username || u.password) throw new Error(`${name} must be an https URL without credentials: ${v}`);
  return u.origin;
}

function origins(env: BuildEnv, names: string[]): string[] {
  const out = names.map((n) => originOf(n, env[n])).filter((o): o is string => !!o);
  return [...new Set(out)].sort();
}

export function contentSecurityPolicy(env: BuildEnv): string {
  // Every server the app calls with fetch (data, sign-in, payments, photo signing).
  const api = origins(env, ['VITE_SUPABASE_URL', 'VITE_DB_REST_URL', 'VITE_AUTH_URL', 'VITE_FUNCTIONS_URL', 'VITE_MEDIA_URL']);
  // Photos: signed URLs from the media Worker or Supabase Storage; data: for demo
  // pictures, blob: for previews before upload.
  const img = origins(env, ['VITE_SUPABASE_URL', 'VITE_MEDIA_URL']);
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'"]],
    ['style-src', ["'self'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...img]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...api]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'none'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** Headers for every response of the app. */
export function securityHeaders(env: BuildEnv): Record<string, string> {
  return {
    'Content-Security-Policy': contentSecurityPolicy(env),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // Sign-in links carry their token after '#', which is never sent; this also keeps
    // page paths out of other sites' logs.
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    // Photo upload uses the file picker (and the phone's camera app), not getUserMedia.
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  };
}

/** dist/_headers in Cloudflare's format. */
export function headersFile(env: BuildEnv): string {
  const all = { ...securityHeaders(env), 'Strict-Transport-Security': 'max-age=31536000' };
  const lines = ['/*', ...Object.entries(all).map(([k, v]) => `  ${k}: ${v}`)];
  // Vite puts a content hash in every file name under assets/: safe to cache for good.
  lines.push('', '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '');
  return lines.join('\n');
}
