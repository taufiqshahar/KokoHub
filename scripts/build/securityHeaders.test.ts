import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, headersFile, originOf, securityHeaders } from './securityHeaders';

const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(name + ' '));

describe('security headers', () => {
  it('demo build: only its own origin', () => {
    const csp = contentSecurityPolicy({});
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self'");
    expect(directive(csp, 'script-src')).toBe("script-src 'self'");
    expect(directive(csp, 'img-src')).toBe("img-src 'self' data: blob:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/unsafe-(inline|eval)/);
  });

  it('portable build: data, sign-in, payments and photos, as origins, once each', () => {
    const csp = contentSecurityPolicy({
      VITE_DB_REST_URL: 'https://db.example.my/rest/v1/',
      VITE_AUTH_URL: 'https://auth.example.my',
      VITE_FUNCTIONS_URL: 'https://auth.example.my/fn',
      VITE_MEDIA_URL: ' https://media.example.my/ ',
    });
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://auth.example.my https://db.example.my https://media.example.my",
    );
    expect(directive(csp, 'img-src')).toBe("img-src 'self' data: blob: https://media.example.my");
  });

  it('Supabase build: its project serves data, sign-in and photos', () => {
    const csp = contentSecurityPolicy({ VITE_SUPABASE_URL: 'https://abc.supabase.co' });
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' https://abc.supabase.co");
    expect(directive(csp, 'img-src')).toContain('https://abc.supabase.co');
  });

  it('refuses settings that would ship a broken or unsafe policy', () => {
    expect(() => originOf('VITE_AUTH_URL', 'auth.example.my')).toThrow(/not a URL/);
    expect(() => originOf('VITE_AUTH_URL', 'http://auth.example.my')).toThrow(/https/);
    expect(() => originOf('VITE_AUTH_URL', 'https://u:p@auth.example.my')).toThrow(/credentials/);
    expect(() => contentSecurityPolicy({ VITE_MEDIA_URL: 'javascript:alert(1)' })).toThrow(/https/);
    expect(originOf('VITE_AUTH_URL', 'http://127.0.0.1:8787/x')).toBe('http://127.0.0.1:8787');
    expect(originOf('VITE_AUTH_URL', '  ')).toBeUndefined();
  });

  it('_headers: every page gets the headers, hashed assets are cached for good', () => {
    const f = headersFile({});
    const [all, assets] = f.split('\n\n');
    expect(all!.split('\n')[0]).toBe('/*');
    for (const h of Object.keys(securityHeaders({}))) expect(all).toContain(`  ${h}: `);
    expect(all).toContain('  Strict-Transport-Security: max-age=31536000');
    expect(assets).toBe('/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n');
    // One header per line, no line breaks smuggled through a value.
    for (const line of all!.split('\n').slice(1)) expect(line).toMatch(/^ {2}[A-Za-z-]+: [^\n]+$/);
  });
});
