import { describe, expect, it } from 'vitest';
import { betterAuth, magicLinkTarget, signInError } from './betterAuth';
import { AppError } from './repo';

const AUTH = 'https://auth.kokohub.my';
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const jwt = (exp: number) => `${b64({ alg: 'ES256' })}.${b64({ sub: 'u1', exp })}.sig`;

interface Call { url: string; method: string; body?: unknown; credentials?: RequestCredentials }

function server(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const c: Call = { url, method: init.method ?? 'GET', credentials: init.credentials, body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(c);
    const path = url.replace(`${AUTH}/api/auth`, '');
    const h = routes[path];
    if (!h) throw new TypeError('Failed to fetch');
    return h(c);
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('betterAuth provider', () => {
  const T0 = 1_900_000_000_000;

  it('reads the user from the session cookie and keeps the JWT get-session hands out', async () => {
    const s = server({ '/get-session': () => json({ user: { id: 'u1', email: 'a@b.my' } }, 200, { 'set-auth-jwt': jwt(T0 / 1000 + 900) }) });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, now: () => T0 });
    expect(await auth.currentUser()).toEqual({ id: 'u1', email: 'a@b.my' });
    expect(await auth.currentUser()).toEqual({ id: 'u1', email: 'a@b.my' });
    expect(await auth.accessToken()).toBe(jwt(T0 / 1000 + 900));
    expect(s.calls.map((c) => c.url)).toEqual([`${AUTH}/api/auth/get-session`]);   // one request in all
    expect(s.calls[0]!.credentials).toBe('include');
  });

  it('renews the JWT a minute before it expires, once for many concurrent callers', async () => {
    let t = T0;
    let n = 0;
    const s = server({ '/token': () => json({ token: jwt(t / 1000 + 900 + n++) }) });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, now: () => t });
    const [a, b, c] = await Promise.all([auth.accessToken(), auth.accessToken(), auth.accessToken()]);
    expect(new Set([a, b, c]).size).toBe(1);
    expect(s.calls).toHaveLength(1);
    t += 13 * 60_000;                                   // 2 minutes left: still fine
    expect(await auth.accessToken()).toBe(a);
    t += 60_000;                                        // inside the last minute: renew
    expect(await auth.accessToken()).not.toBe(a);
    expect(s.calls).toHaveLength(2);
  });

  it('a session that has ended (401) signs the user out and tells the app', async () => {
    let signedIn = true;
    const s = server({
      '/get-session': () => json({ user: { id: 'u1', email: 'a@b.my' } }),
      '/token': () => (signedIn ? json({ token: jwt(T0 / 1000 + 900) }) : json({}, 401)),
    });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, now: () => T0 });
    const seen: unknown[] = [];
    auth.onAuthChange((u) => seen.push(u));
    await auth.currentUser();
    signedIn = false;
    expect(await auth.accessToken()).toBeNull();
    expect(seen).toEqual([null]);
    expect(await auth.currentUser()).toBeNull();
    expect(await auth.accessToken()).toBeNull();
    expect(s.calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(1);
  });

  it('asks for a magic link that returns to this page; maps errors to Malay', async () => {
    let status = 200;
    const s = server({ '/sign-in/magic-link': () => json({ status: true }, status) });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, returnTo: () => 'https://kokohub.my/' });
    await auth.signInWithEmail('cikgu@sekolah.my');
    expect(s.calls[0]).toMatchObject({ method: 'POST', body: { email: 'cikgu@sekolah.my', callbackURL: 'https://kokohub.my/' } });
    status = 429;
    await expect(auth.signInWithEmail('cikgu@sekolah.my')).rejects.toMatchObject({ code: 'rate-limit', message: expect.stringMatching(/10 minit/) });
    status = 500;
    await expect(auth.signInWithEmail('cikgu@sekolah.my')).rejects.toBeInstanceOf(AppError);
  });

  it('Google: gets the consent URL and sends the browser there', async () => {
    const went: string[] = [];
    const s = server({ '/sign-in/social': () => json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1', redirect: false }) });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, navigate: (u) => went.push(u), returnTo: () => 'https://kokohub.my/' });
    await auth.signInWithGoogle();
    expect(went).toEqual(['https://accounts.google.com/o/oauth2/v2/auth?x=1']);
    expect(s.calls[0]!.body).toMatchObject({ provider: 'google', callbackURL: 'https://kokohub.my/', disableRedirect: true });
  });

  it('sign-out forgets the user and the token even if the network fails', async () => {
    const s = server({ '/get-session': () => json({ user: { id: 'u1', email: 'a@b.my' } }, 200, { 'set-auth-jwt': jwt(T0 / 1000 + 900) }) });
    const auth = betterAuth({ authUrl: AUTH, fetch: s.fetchFn, now: () => T0 });
    await auth.currentUser();
    await expect(auth.signOut()).rejects.toMatchObject({ code: 'network' });
    expect(await auth.currentUser()).toBeNull();
    expect(await auth.accessToken()).toBeNull();
  });

  it('offline is reported as such', async () => {
    const auth = betterAuth({ authUrl: AUTH, fetch: server({}).fetchFn });
    await expect(auth.currentUser()).rejects.toMatchObject({ code: 'network' });
  });
});

describe('magicLinkTarget', () => {
  const link = `${AUTH}/api/auth/magic-link/verify?token=abc&callbackURL=https%3A%2F%2Fkokohub.my%2F`;
  it('accepts only a verify link on the auth Worker', () => {
    expect(magicLinkTarget(AUTH, link)).toBe(link);
    expect(magicLinkTarget(AUTH, link.replace('auth.kokohub.my', 'evil.example'))).toBeNull();
    expect(magicLinkTarget(AUTH, `${AUTH}/api/auth/sign-out`)).toBeNull();
    expect(magicLinkTarget(AUTH, `${AUTH}/api/auth/magic-link/verify`)).toBeNull();
    expect(magicLinkTarget(AUTH, 'javascript:alert(1)')).toBeNull();
    expect(magicLinkTarget(AUTH, `https://x@auth.kokohub.my/api/auth/magic-link/verify?token=a`)).toBeNull();
    expect(magicLinkTarget(undefined, link)).toBeNull();
    expect(magicLinkTarget(AUTH, null)).toBeNull();
  });
});

describe('signInError', () => {
  it('explains a used or expired link in Malay', () => {
    expect(signInError('INVALID_TOKEN')).toMatch(/tamat tempoh/);
    expect(signInError(null)).toBeNull();
    expect(signInError('something_else')).toMatch(/tidak berjaya/);
  });
});
