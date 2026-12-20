import { describe, expect, it } from 'vitest';
import { confirmPage } from './auth.ts';
import { magicLinkEmail, sendMagicLink } from './email.ts';
import { readConfig, type Env } from './env.ts';

const base: Env = {
  AUTH_URL: 'https://auth.kokohub.my', APP_URL: 'https://kokohub.my/', BETTER_AUTH_SECRET: 'k'.repeat(40),
  RESEND_API_KEY: 're_x', EMAIL_FROM: 'KokoHub <log-masuk@kokohub.my>',
};

describe('readConfig', () => {
  it('reads a complete production config', () => {
    const c = readConfig({ ...base, APP_ORIGINS: 'https://staging.kokohub.my, https://kokohub.my' });
    expect(c.authUrl).toBe('https://auth.kokohub.my');
    expect(c.appUrl).toBe('https://kokohub.my/');
    expect(c.appOrigins).toEqual(['https://kokohub.my', 'https://staging.kokohub.my']);
    expect(c.google).toBeUndefined();
  });

  it('names every missing setting', () => {
    expect(() => readConfig({})).toThrow('Missing Worker settings: AUTH_URL, APP_URL, BETTER_AUTH_SECRET, RESEND_API_KEY, EMAIL_FROM');
  });

  it('refuses a short secret, plain http, and half a Google config', () => {
    expect(() => readConfig({ ...base, BETTER_AUTH_SECRET: 'short' })).toThrow(/32 characters/);
    expect(() => readConfig({ ...base, AUTH_URL: 'http://auth.kokohub.my' })).toThrow(/https/);
    expect(() => readConfig({ ...base, APP_ORIGINS: 'http://evil.example' })).toThrow(/https/);
    expect(() => readConfig({ ...base, GOOGLE_CLIENT_ID: 'id' })).toThrow(/both/);
    expect(readConfig({ ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' }).google).toEqual({ clientId: 'id', clientSecret: 's' });
  });

  it('allows http only on 127.0.0.1 and only when asked (tests)', () => {
    const local = { ...base, AUTH_URL: 'http://127.0.0.1:8787', APP_URL: 'http://127.0.0.1:5173/' };
    expect(() => readConfig(local)).toThrow(/https/);
    expect(readConfig(local, true).authUrl).toBe('http://127.0.0.1:8787');
    expect(() => readConfig({ ...local, AUTH_URL: 'http://localhost.evil.example' }, true)).toThrow(/https/);
  });
});

describe('confirmPage', () => {
  const cfg = readConfig({ ...base, APP_ORIGINS: 'https://staging.kokohub.my' });
  const verify = (cb: string) => `https://auth.kokohub.my/api/auth/magic-link/verify?token=abc&callbackURL=${encodeURIComponent(cb)}`;

  it('sends the user to the app page that confirms the link, on the app they came from', () => {
    const page = new URL(confirmPage(cfg, verify('https://staging.kokohub.my/sekolah')));
    expect(page.origin + page.pathname).toBe('https://staging.kokohub.my/sekolah');
    expect(decodeURIComponent(page.hash.replace('#/masuk?pautan=', ''))).toBe(verify('https://staging.kokohub.my/sekolah'));
  });

  it('falls back to the main app for an unknown callback, and refuses links off the auth server', () => {
    expect(confirmPage(cfg, verify('https://evil.example/')).startsWith('https://kokohub.my/#/masuk?pautan=')).toBe(true);
    expect(() => confirmPage(cfg, 'https://evil.example/api/auth/magic-link/verify?token=x')).toThrow();
  });
});

describe('magic-link e-mail', () => {
  it('is in Malay, has the link as a button and in the text version, and escapes it', () => {
    const url = 'https://kokohub.my/#/masuk?pautan=a&b="<x>"';
    const m = magicLinkEmail(url);
    expect(m.subject).toBe('Pautan log masuk KokoHub anda');
    expect(m.text).toContain(url);
    expect(m.text).toContain('15 minit');
    expect(m.html).toContain('&quot;&lt;x&gt;&quot;');
    expect(m.html).not.toContain('"<x>"');
  });

  it('is sent through Resend to the one address, with an idempotency key', async () => {
    const calls: { headers: Headers; body: { to: string[]; from: string } }[] = [];
    const fake = (async (_u: string, init: RequestInit) => {
      calls.push({ headers: new Headers(init.headers), body: JSON.parse(init.body as string) });
      return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
    }) as unknown as typeof fetch;
    await sendMagicLink({ apiKey: 're_x', from: 'KokoHub <a@b.my>' }, fake)('cikgu@sekolah.my', 'https://kokohub.my/#/masuk');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.to).toEqual(['cikgu@sekolah.my']);
    expect(calls[0]!.headers.get('Authorization')).toBe('Bearer re_x');
    expect(calls[0]!.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  });
});
