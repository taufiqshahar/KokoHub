// Sign-in through the kokohub-auth Worker (Better Auth), with no client library: a few
// fetch calls. The session lives in an HttpOnly cookie the page cannot read; the page
// only ever holds the short-lived JWT, in memory, for the data API and the Workers.
import type { AuthProvider } from './auth';
import { AppError, type AuthUser } from './repo';

export interface BetterAuthOptions {
  /** The Worker's origin, e.g. https://auth.kokohub.my */
  authUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** Where to send the browser for Google (tests replace it). */
  navigate?: (url: string) => void;
  /** Where the user returns after signing in: this page. */
  returnTo?: () => string;
}

interface Cached { token: string; exp: number }

/** Renew the JWT this long before it expires (it lives 15 minutes). */
const RENEW_MS = 60_000;
const CHANNEL = 'kokohub-auth';

const expOf = (jwt: string): number => {
  try {
    const p = JSON.parse(atob(jwt.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return (p.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
};

const offline = () => new AppError('Tiada sambungan internet. Cuba lagi.', 'network');

export function betterAuth(o: BetterAuthOptions): AuthProvider {
  const base = `${new URL(o.authUrl).origin}/api/auth`;
  const fetchFn = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = o.now ?? Date.now;
  const navigate = o.navigate ?? ((url: string) => window.location.assign(url));
  const returnTo = o.returnTo ?? (() => window.location.origin + window.location.pathname);

  let user: AuthUser | null | undefined;           // undefined = not asked yet
  let cached: Cached | null = null;
  let inflight: Promise<string | null> | null = null;
  const listeners = new Set<(u: AuthUser | null) => void>();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;

  const call = async (path: string, body?: unknown): Promise<Response> => {
    try {
      return await fetchFn(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'include',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw offline();
    }
  };

  const setUser = (u: AuthUser | null) => {
    const changed = user !== undefined && (user?.id ?? null) !== (u?.id ?? null);
    user = u;
    if (!u) cached = null;
    if (changed) for (const cb of listeners) cb(u);
  };

  const fetchToken = async (): Promise<string | null> => {
    const res = await call('/token');
    if (res.status === 401) { setUser(null); return null; }
    if (!res.ok) throw new AppError('Perkhidmatan log masuk tidak tersedia. Cuba lagi sebentar.', 'auth');
    const { token } = (await res.json()) as { token: string };
    cached = { token, exp: expOf(token) };
    return token;
  };

  // Another tab signed in or out: follow it.
  channel?.addEventListener('message', () => {
    cached = null;
    user = undefined;
    provider.currentUser().then((u) => { for (const cb of listeners) cb(u); }, () => { /* offline: next request retries */ });
  });

  const provider: AuthProvider = {
    async currentUser() {
      if (user !== undefined) return user;
      const res = await call('/get-session');
      if (!res.ok) throw new AppError('Perkhidmatan log masuk tidak tersedia. Cuba lagi sebentar.', 'auth');
      const s = (await res.json()) as { user: { id: string; email: string } } | null;
      // get-session also hands out a fresh JWT: keep it, saving a request.
      const jwt = res.headers.get('set-auth-jwt');
      if (s && jwt) cached = { token: jwt, exp: expOf(jwt) };
      setUser(s ? { id: s.user.id, email: s.user.email } : null);
      return user ?? null;
    },

    async accessToken() {
      if (cached && cached.exp - RENEW_MS > now()) return cached.token;
      if (user === null) return null;
      // Many requests at once (a page load) share one renewal.
      inflight ??= fetchToken().finally(() => { inflight = null; });
      return inflight;
    },

    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    async signInWithEmail(email) {
      const res = await call('/sign-in/magic-link', { email, callbackURL: returnTo() });
      if (res.ok) return;
      if (res.status === 429) throw new AppError('Terlalu banyak permintaan pautan. Tunggu 10 minit dan cuba lagi.', 'rate-limit');
      if (res.status === 400) throw new AppError('Masukkan e-mel yang sah.', 'invalid');
      throw new AppError('Pautan log masuk tidak dapat dihantar. Cuba lagi sebentar.', 'auth');
    },

    async signInWithGoogle() {
      const back = returnTo();
      const res = await call('/sign-in/social', { provider: 'google', callbackURL: back, errorCallbackURL: back, disableRedirect: true });
      const body = (await res.json().catch(() => null)) as { url?: string } | null;
      if (!res.ok || !body?.url) throw new AppError('Log masuk Google tidak tersedia. Gunakan pautan e-mel.', 'auth');
      navigate(body.url);
    },

    async signOut() {
      try {
        await call('/sign-out', {});
      } finally {
        setUser(null);
        channel?.postMessage('signed-out');
      }
    },
  };
  return provider;
}

/**
 * The verify link from a sign-in e-mail (#/masuk?pautan=…), if it is a genuine link to
 * our auth Worker; null for anything else, so the page never forwards to another site.
 */
export function magicLinkTarget(authUrl: string | undefined, pautan: string | null): string | null {
  if (!authUrl || !pautan) return null;
  try {
    const u = new URL(pautan);
    const ok = u.origin === new URL(authUrl).origin && u.pathname === '/api/auth/magic-link/verify'
      && !!u.searchParams.get('token') && !u.username && !u.password;
    return ok ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Malay text for the ?error= code Better Auth adds when sending the user back. */
export function signInError(code: string | null): string | null {
  if (!code) return null;
  if (/INVALID_TOKEN|EXPIRED_TOKEN|ATTEMPTS_EXCEEDED|failed_to_create_session/i.test(code)) {
    return 'Pautan log masuk ini tidak sah, telah digunakan atau telah tamat tempoh. Minta pautan baharu di bawah.';
  }
  if (/access_denied|state/i.test(code)) return 'Log masuk Google dibatalkan atau tamat masa. Cuba lagi.';
  return 'Log masuk tidak berjaya. Cuba lagi.';
}
