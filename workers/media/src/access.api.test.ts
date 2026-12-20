// The media Worker's access check against a real PostgREST (npm run test:api):
// the user's token is forwarded to rpc/media_access, as in production.
import { describe, expect, it } from 'vitest';
import { PostgrestRepo } from '../../../src/data/postgrestRepo.ts';
import { testEnv, token } from '../../../src/data/testToken.ts';
import { clearAccessCache, lookupAccess } from './access.ts';
import type { Config } from './env.ts';

const API = testEnv('KOKOHUB_API_URL');

describe.skipIf(!API)('media Worker access check against PostgREST', () => {
  const cfg: Config = { dbRestUrl: API!, signingKey: 'x'.repeat(32), origins: [] };
  const admin = { id: crypto.randomUUID(), email: 'media-admin@sekolah.test' };
  const other = { id: crypto.randomUUID(), email: 'media-other@sekolah.test' };

  it('member, non-member and bad token', async () => {
    let user: typeof admin | null = admin;
    const repo = new PostgrestRepo({
      restUrl: API!, functionsUrl: 'http://127.0.0.1:9', media: { upload: async () => '', url: async (p) => p },
      auth: {
        currentUser: async () => user, accessToken: async () => (user ? await token(user) : null), onAuthChange: () => () => {},
        signInWithEmail: async () => {}, signInWithGoogle: async () => {}, signOut: async () => {},
      },
    });
    const school = await repo.createSchool({ name: 'SMK MEDIA', level: 'menengah', year: 2027, adminName: 'Cikgu Admin' });
    user = null;
    clearAccessCache();
    expect(await lookupAccess(cfg, await token(admin), school, fetch, Date.now()))
      .toEqual({ userId: admin.id, role: 'admin', subscription: expect.stringMatching(/^(trial|active)$/) });
    expect(await lookupAccess(cfg, await token(other), school, fetch, Date.now())).toBe('not-member');
    expect(await lookupAccess(cfg, await token(admin, { expiresIn: -60 }), school, fetch, Date.now())).toBe('unauthenticated');
    expect(await lookupAccess(cfg, await token(admin, { secret: 'forged-secret-that-is-long-enough-32' }), school, fetch, Date.now()))
      .toBe('unauthenticated');
  });
});
